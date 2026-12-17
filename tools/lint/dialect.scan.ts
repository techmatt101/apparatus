/**
 * What in `sim/` and `contract/` is outside the dialect: the subset of TypeScript that also
 * compiles under AssemblyScript (asc 0.28.20) and behaves the same there, so one source serves both
 * compilers. The rules come from the fixtures beside it (`fixtures/fails/*.ts` are the constructs asc
 * rejects and `fixtures/ok/*.ts` the ones both compilers accept and run alike, checked against both by
 * `compileFixtures.mjs`), plus a few more this scanner's own probes of asc found (missing return and field types, inline object
 * types, `ReadonlyMap`, `Math.max` of three, `new Set(list)`...). Used by the dialect plugin
 * (`dialectPlugin.ts`), which reports each finding at its line under a lint rule of its own (`dialect/<id>`).
 *
 * Every file is parsed once with the oxc parser (vite's `parseAst`, handed in by the caller) and walked once, with a scope analysis good enough to tell a closure that
 * captures a local, a parameter or `this` from one that reads only its own names and the module's.
 * Across files it knows what each top-level name is (a class with or without a constructor, an
 * interface, an enum, a type alias), so an object literal can be judged by the type it is written for
 * and a class passed as a value can be told from a function.
 *
 * Two kinds of rule:
 * - hard: asc refuses it (or the dialect bans it outright), and the scanner
 *   sees it for certain;
 * - heuristic: the integer and narrowing traps no syntax can prove (asc compiles both spellings but they
 *   part at run time, or the scanner can't see the types), named as guesses: a wrong guess is exempted at its line, with why.
 */
import { ENGINE_HOST_ONLY } from '../asc/hostOnly.ts';
import { isTestCode, matches, resolveSpecifier } from './architecture.scan.ts';

/** A rule's stable id: its lint rule's name (`dialect/<id>` in `.oxlintrc.json`), so a value never changes once written. */
export const DialectRule = {
    // ---- Syntax asc doesn't parse or doesn't implement ----
    HASH_PRIVATE: 'hash-private',
    IMPORT_TYPE: 'import-type',
    ALIAS_IMPORT: 'alias-import',
    DEFAULT_EXPORT: 'default-export',
    FOR_OF: 'for-of',
    FOR_IN: 'for-in',
    SYMBOL_ITERATOR: 'symbol-iterator',
    OPTIONAL_CHAINING: 'optional-chaining',
    NULLISH: 'nullish',
    LOGICAL_ASSIGN: 'logical-assign',
    DESTRUCTURING: 'destructuring',
    SPREAD_REST: 'spread-rest',
    TRY_CATCH: 'try-catch',
    TYPEOF: 'typeof',
    LABELLED: 'labelled',
    IDENTIFIER_OF: 'identifier-of',
    IN_DELETE: 'in-delete',
    ASYNC_AWAIT: 'async-await',
    GENERATOR: 'generator',
    REGEX_LITERAL: 'regex-literal',
    LOCAL_CLASS: 'local-class',
    STATIC_BLOCK: 'static-block',
    OVERLOAD: 'overload',
    GENERIC_ARROW: 'generic-arrow',
    // ---- Types asc has no form for ----
    STRING_ENUM: 'string-enum',
    UNION_TYPE: 'union-type',
    INTERSECTION_TYPE: 'intersection-type',
    LITERAL_TYPE: 'literal-type',
    TYPE_LITERAL: 'type-literal',
    UNDEFINED: 'undefined',
    ANY_UNKNOWN: 'any-unknown',
    TUPLE: 'tuple',
    RECORD_MAPPED: 'record-mapped',
    BANNED_TYPE: 'banned-type',
    EXPORTED_TYPE_ALIAS: 'exported-type-alias',
    // ---- Declarations asc wants written out ----
    MISSING_RETURN_TYPE: 'missing-return-type',
    UNTYPED_FIELD: 'untyped-field',
    UNTYPED_PARAM: 'untyped-param',
    OPTIONAL_MEMBER: 'optional-member',
    AMBIENT_FIELD: 'ambient-field',
    INTERFACE_ACCESSOR: 'interface-accessor',
    // ---- Objects and classes ----
    OBJECT_LITERAL_METHOD: 'object-literal-method',
    GETTER_IN_LITERAL: 'getter-in-literal',
    INTERFACE_LITERAL: 'interface-literal',
    CTOR_CLASS_LITERAL: 'ctor-class-literal',
    UNTYPED_LITERAL: 'untyped-literal',
    COMPUTED_KEY: 'computed-key',
    STRING_INDEX_ACCESS: 'string-index-access',
    CLASS_AS_VALUE: 'class-as-value',
    METHOD_REFERENCE: 'method-reference',
    // ---- Closures ----
    CAPTURING_CLOSURE: 'capturing-closure',
    CLOSURE_ARRAY_METHOD: 'closure-array-method',
    // ---- The library ----
    BANNED_GLOBAL: 'banned-global',
    ARRAY_FIND: 'array-find',
    SORT_DEFAULT: 'sort-default',
    MAP_ITERATOR: 'map-iterator',
    COLLECTION_INIT: 'collection-init',
    MATH_ARITY: 'math-arity',
    MISSING_METHOD: 'missing-method',
    // ---- Numbers ----
    CAST_TO_INT: 'cast-to-int',
    BITWISE_LITERAL_FIRST: 'bitwise-literal-first',
    NUMBER_INDEX: 'number-index',
    UNTYPED_WHOLE_NUMBER: 'untyped-whole-number',
    // ---- Heuristics ----
    OBJECT_LITERAL: 'object-literal',
    INT_DIVISION: 'int-division',
    UNANNOTATED_INT_LET: 'unannotated-int-let',
    SHIFT_TO_UNSIGNED: 'shift-to-unsigned',
    NUMBER_TO_STRING: 'number-to-string',
    STRING_CONCAT: 'string-concat',
    MAP_GET_UNGUARDED: 'map-get-unguarded',
    FIELD_NARROWING: 'field-narrowing',
    INSTANCEOF_NARROWING: 'instanceof-narrowing',
    THIS_BEFORE_FIELDS_SET: 'this-before-fields-set',
} as const;
export type DialectRule = (typeof DialectRule)[keyof typeof DialectRule];

/** How sure a finding is. */
export const Certainty = {
    /** asc refuses it, or the dialect bans it outright, and the scanner sees it for certain. */
    HARD: 'hard',
    /** A guess at a trap no syntax can prove: read each one. */
    HEURISTIC: 'heuristic',
} as const;
export type Certainty = (typeof Certainty)[keyof typeof Certainty];

/** What a rule bans and what to write instead. */
export interface DialectRuleInfo {
    readonly rule : DialectRule;
    readonly certainty : Certainty;
    /** What it bans, briefly. */
    readonly bans : string;
    /** What to write instead: one line. */
    readonly instead : string;
}

const hard = (rule : DialectRule, bans : string, instead : string) : DialectRuleInfo => ({ rule, certainty: Certainty.HARD, bans, instead });
const guess = (rule : DialectRule, bans : string, instead : string) : DialectRuleInfo => ({ rule, certainty: Certainty.HEURISTIC, bans, instead });

/** Every rule, in the order reports list them. */
export const DIALECT_RULES : readonly DialectRuleInfo[] = [
    hard(DialectRule.HASH_PRIVATE, '`#private` members and their uses', '`private` (TS1127 under asc)'),
    hard(DialectRule.IMPORT_TYPE, '`import type`, `import { type X }`, `export type { }`, `import(\'…\')` types', 'a plain `import { X }` (the dialect\'s tsconfig has verbatimModuleSyntax off)'),
    hard(DialectRule.ALIAS_IMPORT, 'an `@sim/` or `@contract/` import inside sim/ or contract/', 'a relative import: a file reached both ways is two modules under asc'),
    hard(DialectRule.DEFAULT_EXPORT, '`export default`', 'a named export (asc accepts it; the dialect keeps one spelling)'),
    hard(DialectRule.FOR_OF, '`for…of`', 'an indexed loop; `keysOf`/`valuesOf`/`setValuesOf` for a Map or Set'),
    hard(DialectRule.FOR_IN, '`for…in`', 'an indexed loop over an array of rows'),
    hard(DialectRule.SYMBOL_ITERATOR, '`Symbol` and `[Symbol.iterator]`', 'expose the array, or `size`/`at(i)`'),
    hard(DialectRule.OPTIONAL_CHAINING, '`?.`', 'copy to a local and check `!== null`'),
    hard(DialectRule.NULLISH, '`??` and `??=`', '`x !== null ? x : fallback` (copy a field to a local first)'),
    hard(DialectRule.LOGICAL_ASSIGN, '`||=` and `&&=`', '`if (!x) x = y;` written out'),
    hard(DialectRule.DESTRUCTURING, 'object and array destructuring', 'read the fields or index the array'),
    hard(DialectRule.SPREAD_REST, 'spread (`...x` in arrays, objects and calls) and rest parameters', '`concat`/`slice`/`push`, copy fields by hand, fixed arities'),
    hard(DialectRule.TRY_CATCH, '`try`/`catch`', 'validate first; `throw` only for "cannot happen" (the host validates saves)'),
    hard(DialectRule.TYPEOF, '`typeof` (as an operator or a type query)', 'the real type: a class with a kind, an abstract base'),
    hard(DialectRule.LABELLED, 'labelled statements', 'a flag, or a helper that returns'),
    hard(DialectRule.IDENTIFIER_OF, 'a binding named `of`', 'any other name (asc parses `of` as a keyword there)'),
    hard(DialectRule.IN_DELETE, 'the `in` and `delete` operators', 'a field or a Map\'s `has`/`delete`'),
    hard(DialectRule.ASYNC_AWAIT, '`async`, `await` and `import()`', 'the host does the waiting and calls in'),
    hard(DialectRule.GENERATOR, 'generator functions', 'fill and return an array'),
    hard(DialectRule.REGEX_LITERAL, 'regular expression literals', 'string methods (`startsWith`, `indexOf`, `split`), or the host'),
    hard(DialectRule.LOCAL_CLASS, 'a class expression, or a class declared inside a function or block', 'a top-level class (AS100 block-scoped classes)'),
    hard(DialectRule.STATIC_BLOCK, '`static { }` blocks', 'a static field set by a function call'),
    hard(DialectRule.OVERLOAD, 'overload signatures', 'one signature, or two functions with their own names'),
    hard(DialectRule.GENERIC_ARROW, 'a generic arrow function (`<T>(x : T) => …`)', 'a generic function declaration'),
    hard(DialectRule.STRING_ENUM, 'a string enum', 'a numeric enum, a names table and a reverse lookup (`enum SavedPart { NONE = -1, … }`, `SAVED_PART_NAMES`)'),
    hard(DialectRule.UNION_TYPE, 'a union other than `Ref | null` (and `number | null`, `bool | null`, `Enum | null`: a value type can\'t be null)', 'an abstract base, a class with a kind, or a sentinel (`HoldKind.NONE`)'),
    hard(DialectRule.INTERSECTION_TYPE, 'intersection types (`A & B`)', 'an interface that extends both'),
    hard(DialectRule.LITERAL_TYPE, 'a literal as a type (`x : 3`, `kind : \'card\'`)', 'an enum member'),
    hard(DialectRule.TYPE_LITERAL, 'an inline object type (`{ x : number }`)', 'a named class with no constructor, or an interface a class implements'),
    hard(DialectRule.UNDEFINED, '`undefined`, as a type or a value', '`Ref | null`, a default parameter, or a sentinel value'),
    hard(DialectRule.ANY_UNKNOWN, '`any`, `unknown` and `object`', 'the real type; a writer/reader for saves (`SaveWriter`, `SaveValue`)'),
    hard(DialectRule.TUPLE, 'tuple types', 'a small value class'),
    hard(DialectRule.RECORD_MAPPED, '`Record`/`Partial`/`Pick`/`Omit`/…, `keyof`, mapped, conditional and indexed types, index signatures, `as const`, `satisfies`, template-literal types', 'an array indexed by an enum (with an order test), row classes, or a Map'),
    hard(DialectRule.BANNED_TYPE, '`StaticArray`, `i64`/`u64`, `ReadonlyMap`/`ReadonlySet`/`ReadonlyArray`, `Iterable`, `Promise`, `Function`, DOM and canvas types', '`T[]`/`readonly T[]`, `Map`, `Set`, typed arrays, a function type; drawing stays in client/'),
    hard(DialectRule.EXPORTED_TYPE_ALIAS, 'an exported `type X =` alias', 'name the class, enum or interface itself; client and ui (verbatimModuleSyntax) can\'t import an alias by a plain import'),
    hard(DialectRule.MISSING_RETURN_TYPE, 'a function, method or getter with no return type (and an arrow kept in an unannotated variable)', 'write `: T` (TS1110 under asc: it infers none)'),
    hard(DialectRule.UNTYPED_FIELD, 'a class field with no type annotation', '`x : number = 0` (`: i32` for counters and indices)'),
    hard(DialectRule.UNTYPED_PARAM, 'a parameter with no type annotation outside a callback', 'write `: T`'),
    hard(DialectRule.OPTIONAL_MEMBER, '`x? : T` (properties, parameters, methods)', '`x : T = default` or `x : Ref | null = null`'),
    hard(DialectRule.AMBIENT_FIELD, '`declare` and `abstract` fields', 'a field with a value, or an abstract getter'),
    hard(DialectRule.INTERFACE_ACCESSOR, 'a getter or setter in an interface', 'a method, or a field'),
    hard(DialectRule.OBJECT_LITERAL_METHOD, 'a method written in an object literal (`{ press() { … } }`)', 'a class extending a role (`class NapAction extends ActionSource { press() : void {…} }`)'),
    hard(DialectRule.GETTER_IN_LITERAL, 'a getter or setter in an object literal', 'a class with the getter'),
    hard(DialectRule.INTERFACE_LITERAL, 'an object literal written for an interface', 'a class implementing it, or extending an abstract base (AS100 interface hidden classes)'),
    hard(DialectRule.CTOR_CLASS_LITERAL, 'an object literal written for a class with a constructor', '`new X(…)`, or drop the constructor (AS216)'),
    hard(DialectRule.UNTYPED_LITERAL, 'an object literal kept in a variable with no type (`const lines = { … }`)', 'type the variable as a class with no constructor (TS2322 `<object>` to `auto` under asc)'),
    hard(DialectRule.COMPUTED_KEY, 'a computed key (`{ [k]: v }`, `[Symbol.iterator]()`)', 'an array indexed by the enum, or a Map'),
    hard(DialectRule.STRING_INDEX_ACCESS, 'reading a member by a name (`this[name]`, `obj[\'x\']`, `obj[key]` with a string key)', 'flags in an array indexed by an enum, or a Map'),
    hard(DialectRule.CLASS_AS_VALUE, 'a class passed or kept as a value (`world.get(HidingFeature)`), and constructor types', '`HidingFeature.in(world)` looking up by a `FeatureId`'),
    hard(DialectRule.METHOD_REFERENCE, 'a method taken as a value (`this.update` uncalled)', 'a small class holding the owner, or call it in place'),
    hard(DialectRule.CAPTURING_CLOSURE, 'a closure reading a local, a parameter or `this` of an enclosing function (a listener, source or factory)', 'a named class extending a role (`Listener`, `Taker`, `Scale`, `ActionSource`, `PoolFactory`, `Wait`, `Ender`, `Body`) holding what it needs'),
    hard(DialectRule.CLOSURE_ARRAY_METHOD, 'a capturing closure passed straight to `map`/`filter`/`some`/`every`/`forEach`/`findIndex`/`reduce`/`sort`', 'an indexed loop'),
    hard(DialectRule.BANNED_GLOBAL, '`JSON`, `Object`, `console`, `Date`, `performance`, `Math.random`, the DOM and timers, `String(`/`Number(`/`Boolean(`', 'the host passes values in; `Random` for draws; `n.toString()` for an i32'),
    hard(DialectRule.ARRAY_FIND, '`find`, `findLast`, `flatMap`, `toSorted`, `toReversed`, `toSpliced`, `Array.from`, `Array.of`', '`findIndex` then index; a loop that pushes; `slice()` then `sortStably`'),
    hard(DialectRule.SORT_DEFAULT, '`sort()` of an array, with a comparator or without: asc\'s is not stable past 48 items (two equal items can come out the other way round), and wants a comparator', '`sortStably(items, (a : T, b : T) : i32 => …)` (`sim/engine/util/sortStably.ts`)'),
    hard(DialectRule.MAP_ITERATOR, '`keys()`/`values()`/`entries()` (iterators in JavaScript, arrays under asc), a Map\'s or Set\'s `forEach`', '`keysOf(map)`/`valuesOf(map)`/`setValuesOf(set)` and an indexed loop'),
    hard(DialectRule.COLLECTION_INIT, '`new Map(entries)` and `new Set(list)`', '`new Set<T>()` then `add` in a loop'),
    hard(DialectRule.MATH_ARITY, '`Math.min`/`max`/`hypot` with other than two arguments', 'nest them: `Math.max(a, Math.max(b, c))`'),
    hard(DialectRule.MISSING_METHOD, '`toFixed`, `toPrecision`, `toExponential`', 'the host formats fractions'),
    hard(DialectRule.CAST_TO_INT, '`<i32>x` and `x as i32` (a conversion under asc, nothing in TypeScript)', '`i32(x)`'),
    hard(DialectRule.BITWISE_LITERAL_FIRST, 'a literal first in a bitwise expression (`1 | state`, `1 << n`) that may land in an f64', '`state | 1`; for a shift, an i32 local first (`const bits : i32 = 1 << n`): the literal is taken as i64 there'),
    hard(DialectRule.UNTYPED_WHOLE_NUMBER, 'a `const` or `let` with no type, set from whole-number literals alone (`= 40`, `= 2 * 60`, `= 1 << 14`): an i32 under asc, a number in TypeScript, so a division by it parts', '`: number` for a quantity, `: i32` for an index, a count or a bit pattern; a `for` counter may stay as it is'),
    hard(DialectRule.NUMBER_INDEX, 'an index that is a `Math.floor(…)`-style number, or a `for` counter typed `number`', '`xs[i32(Math.floor(x))]`; `let i = 0` or `let i : i32`'),
    guess(DialectRule.OBJECT_LITERAL, 'an object literal whose type the scanner can\'t see (an argument, a field, a type literal)', 'type it as a class with no constructor, or `new` a class'),
    guess(DialectRule.INT_DIVISION, '`/` where both sides may be integers under asc (`.length`, counters, int-literal `let`s and `const`s, enum members, `i32`s)', '`f64(a) / f64(b)`, or `i32(a / b)` when a whole number is meant'),
    guess(DialectRule.UNANNOTATED_INT_LET, 'a `let` initialised with a whole number and no type, later given what may be a fraction, or multiplied or divided in place (asc makes it an i32)', '`let x : number = 0` for a quantity; leave counters as they are'),
    guess(DialectRule.SHIFT_TO_UNSIGNED, '`x >>> 0` to read a value as unsigned', '`f64(u32(x))`, or `toUint32(x)` for a value that may be out of range'),
    guess(DialectRule.NUMBER_TO_STRING, 'a number that may be an f64 turned into a string (template literal, `toString()`): asc prints `3` as `3.0`', 'print only an i32 (`i32(n)`), or let the host format it'),
    guess(DialectRule.STRING_CONCAT, '`\'text\' + x` where `x` may not be a string: asc refuses to add a number to a string', 'a template literal of an i32, or `x.toString()` on an i32'),
    guess(DialectRule.MAP_GET_UNGUARDED, 'a Map\'s `get(k)` with no `has(k)` before it in the function: asc traps on a missing key', '`if (m.has(k)) { const v = m.get(k); … }`'),
    guess(DialectRule.FIELD_NARROWING, 'a nullable field used after a check on the field itself', 'copy it to a local first, or write `this.x!` after the check'),
    guess(DialectRule.INSTANCEOF_NARROWING, 'a value used as the subclass after `instanceof` without a cast', '`(a as Cat).purr()` after the check'),
    guess(DialectRule.THIS_BEFORE_FIELDS_SET, '`this` read in a constructor before every field without an initialiser is set', 'set those fields from locals first, or declare the late one `field! : T`'),
];

const INFO_BY_RULE = new Map(DIALECT_RULES.map((info) => [info.rule, info]));

/** What a rule bans and what to write instead. */
export function ruleInfo(rule : DialectRule) : DialectRuleInfo {
    return INFO_BY_RULE.get(rule)!;
}

/** One construct outside the dialect. */
export interface DialectFinding {
    /** Path in the tree scanned. */
    readonly file : string;
    /** 1-based. */
    readonly line : number;
    readonly rule : DialectRule;
    /** The source line, trimmed. */
    readonly text : string;
    /** More about it, where there is more: what a closure captures, what kind of alias is exported. */
    readonly detail : string;
}

/** The oxc parser as vite exposes it (`parseAst` from `vitest/node` or `vite`). */
export type ParseTypeScript = (source : string, options : { lang : 'ts'; preserveParens : boolean }, filename : string) => object;

/** Which files of a tree are held to the dialect: those its folders match, but tests, test support and the host-only files. */
export interface DialectScope {
    readonly folders : readonly string[];
    /** The files of those folders that are the host's side, TypeScript by nature (as check-asc leaves them out), with why. */
    readonly hostOnly : ReadonlyMap<string, string>;
}

/** The engine's: its contract/ and sim/, and each module's (`mapgen/sim/`), less tools/asc/hostOnly.ts. */
export const ENGINE_DIALECT : DialectScope = { folders: ['sim/**', 'contract/**', '*/sim/**', '*/contract/**'], hostOnly: ENGINE_HOST_ONLY };

/** Whether a path in a tree is held to the dialect (the engine's by default; a game passes its own scope). */
export function isDialectFile(path : string, scope : DialectScope = ENGINE_DIALECT) : boolean {
    return matches(scope.folders, path) && !isTestCode(path) && path.endsWith('.ts') && !scope.hostOnly.has(path);
}

// ---------------------------------------------------------------------------------------------------
// The AST, as oxc gives it: ESTree with TypeScript nodes, offsets in UTF-16 code units.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = { readonly type : string; readonly start : number; readonly end : number; readonly [key : string] : any };

/** TypeScript nodes that are values or statements, not types: everything else starting `TS` is a type. */
const VALUE_TS = new Set([
    'TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'TSTypeAssertion', 'TSInstantiationExpression',
    'TSEnumDeclaration', 'TSEnumBody', 'TSEnumMember', 'TSParameterProperty', 'TSExportAssignment',
    'TSAbstractMethodDefinition', 'TSAbstractPropertyDefinition', 'TSAbstractAccessorProperty',
    'TSModuleDeclaration', 'TSModuleBlock', 'TSImportEqualsDeclaration', 'TSExternalModuleReference', 'TSNamespaceExportDeclaration',
]);
const isTypeNode = (type : string) => type.startsWith('TS') && !VALUE_TS.has(type);
const FUNCTION_TYPES = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const CLASS_MEMBERS = new Set(['MethodDefinition', 'PropertyDefinition', 'AccessorProperty', 'TSAbstractMethodDefinition', 'TSAbstractPropertyDefinition', 'TSAbstractAccessorProperty']);

const RECORD_MAPPED_NAMES = new Set([
    'Record', 'Partial', 'Required', 'Readonly', 'Pick', 'Omit', 'Exclude', 'Extract', 'NonNullable',
    'ReturnType', 'Parameters', 'InstanceType', 'ConstructorParameters', 'Awaited', 'ThisType', 'const',
]);
/** asc's own types, also callable or constructible there, that tsc and JavaScript don't have. */
const BANNED_TYPE_VALUES = new Set(['StaticArray', 'i64', 'u64', 'isize']);
const BANNED_TYPE_NAMES = new Set([
    ...BANNED_TYPE_VALUES, 'ReadonlyMap', 'ReadonlySet', 'ReadonlyArray', 'WeakMap', 'WeakSet', 'WeakRef',
    'Iterable', 'Iterator', 'IterableIterator', 'IteratorResult', 'Generator', 'AsyncGenerator', 'ArrayLike',
    'Promise', 'PromiseLike', 'Function', 'Object', 'Symbol', 'Date', 'RegExp', 'BigInt',
    'CanvasRenderingContext2D', 'OffscreenCanvasRenderingContext2D', 'HTMLCanvasElement', 'HTMLElement', 'HTMLImageElement',
    'HTMLAudioElement', 'HTMLVideoElement', 'HTMLInputElement', 'HTMLDivElement', 'Element', 'Document', 'Window', 'Node',
    'Event', 'KeyboardEvent', 'MouseEvent', 'PointerEvent', 'TouchEvent', 'WheelEvent', 'Touch', 'TouchList', 'EventTarget',
    'OffscreenCanvas', 'ImageBitmap', 'ImageData', 'CanvasImageSource', 'CanvasGradient', 'CanvasPattern', 'Path2D',
    'TextMetrics', 'DOMMatrix', 'DOMRect', 'AudioContext', 'AudioBuffer', 'AudioNode', 'GainNode', 'AudioParam',
    'OscillatorNode', 'AudioBufferSourceNode', 'Storage', 'FrameRequestCallback', 'DOMHighResTimeStamp', 'Gamepad',
]);
/** Globals the dialect never reads (the host passes values in). */
const BANNED_GLOBALS = new Set([
    'JSON', 'Object', 'console', 'Date', 'performance', 'window', 'document', 'navigator', 'localStorage', 'sessionStorage',
    'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame',
    'queueMicrotask', 'structuredClone', 'globalThis', 'self', 'fetch', 'location', 'history', 'crypto', 'alert',
    'Promise', 'RegExp', 'Reflect', 'Proxy', 'WeakMap', 'WeakSet', 'WeakRef', 'Intl', 'BigInt', 'Symbol', 'eval',
    'Image', 'Path2D', 'OffscreenCanvas', 'AudioContext', 'ImageData', 'DOMMatrix', 'Function', 'process', 'require',
]);
/** Global conversions called as functions: asc has none (AS234). */
const CONVERSION_CALLS = new Set(['String', 'Number', 'Boolean', 'Object', 'Array', 'Symbol']);
const INT_TYPE_NAMES = new Set(['i8', 'u8', 'i16', 'u16', 'i32', 'u32', 'i64', 'u64', 'isize', 'usize']);
/** Methods asc's arrays lack. */
const MISSING_ARRAY_METHODS = new Set(['find', 'findLast', 'flatMap', 'toSorted', 'toReversed', 'toSpliced']);
const MISSING_NUMBER_METHODS = new Set(['toFixed', 'toPrecision', 'toExponential']);
const ITERATOR_METHODS = new Set(['keys', 'values', 'entries']);
/** Array methods that take a callback: a capturing closure passed to one becomes a loop. */
const LOOP_METHODS = new Set(['map', 'filter', 'some', 'every', 'forEach', 'findIndex', 'findLastIndex', 'reduce', 'reduceRight', 'sort', 'find', 'findLast', 'flatMap']);
const TWO_ARGUMENT_MATH = new Set(['min', 'max', 'hypot']);
/** Array methods whose result has the receiver's type. */
const KEEPS_ARRAY_TYPE = new Set(['filter', 'slice', 'concat', 'splice', 'reverse', 'sort', 'fill']);
const BITWISE = new Set(['|', '&', '^', '<<', '>>', '>>>']);
const ROUNDING = new Set(['floor', 'ceil', 'round', 'trunc']);

// ---------------------------------------------------------------------------------------------------
// What values are, as far as a scanner can tell: enough for the integer and string guesses.

const ValueKind = {
    UNKNOWN: 0,
    STRING: 1,
    /** An i32 under asc: `.length`, counters, int-literal `let`s, enum members, `i32()`. */
    INT: 2,
    /** A whole-number literal: takes the other side's type. */
    INT_LITERAL: 3,
    NUMBER: 4,
    BOOL: 5,
    MAP: 6,
    SET: 7,
    OTHER: 8,
} as const;
type ValueKind = (typeof ValueKind)[keyof typeof ValueKind];

const INT_METHODS = new Set(['indexOf', 'lastIndexOf', 'findIndex', 'findLastIndex', 'charCodeAt', 'codePointAt', 'search', 'localeCompare']);
const STRING_METHODS = new Set([
    'toString', 'toUpperCase', 'toLowerCase', 'trim', 'trimStart', 'trimEnd', 'padStart', 'padEnd', 'repeat', 'replace',
    'replaceAll', 'substring', 'charAt', 'join', 'toFixed', 'toPrecision', 'normalize', 'fromCharCode',
]);
const INT_NAMES = new Set(['length', 'size']);

/** The kind of a written type. */
function kindOfType(type : Node | null, enums : ReadonlySet<string>) : ValueKind {
    if (type === null) return ValueKind.UNKNOWN;
    switch (type.type) {
        case 'TSStringKeyword': return ValueKind.STRING;
        case 'TSNumberKeyword': return ValueKind.NUMBER;
        case 'TSBooleanKeyword': return ValueKind.BOOL;
        case 'TSLiteralType': return typeof type.literal.value === 'string' ? ValueKind.STRING : typeof type.literal.value === 'number' ? ValueKind.NUMBER : ValueKind.OTHER;
        case 'TSTemplateLiteralType': return ValueKind.STRING;
        case 'TSTypeOperator': return type.operator === 'keyof' ? ValueKind.STRING : kindOfType(type.typeAnnotation, enums);
        case 'TSUnionType': {
            const kinds = new Set<ValueKind>();
            for (const each of type.types) if (each.type !== 'TSNullKeyword' && each.type !== 'TSUndefinedKeyword') kinds.add(kindOfType(each, enums));
            return kinds.size === 1 ? [...kinds][0] : ValueKind.OTHER;
        }
        case 'TSTypeReference': {
            const name = type.typeName.type === 'Identifier' ? type.typeName.name : '';
            if (INT_TYPE_NAMES.has(name)) return ValueKind.INT;
            if (name === 'f64' || name === 'f32') return ValueKind.NUMBER;
            if (name === 'bool') return ValueKind.BOOL;
            if (name === 'Map' || name === 'ReadonlyMap' || name === 'WeakMap') return ValueKind.MAP;
            if (name === 'Set' || name === 'ReadonlySet' || name === 'WeakSet') return ValueKind.SET;
            if (enums.has(name)) return ValueKind.INT;
            return ValueKind.OTHER;
        }
        default: return ValueKind.OTHER;
    }
}

/** The kind of a value from its literal alone (an initialiser): no names looked up. */
function kindOfLiteral(value : Node | null) : ValueKind {
    if (value === null) return ValueKind.UNKNOWN;
    if (value.type === 'Literal') {
        if (typeof value.value === 'string') return ValueKind.STRING;
        if (typeof value.value === 'boolean') return ValueKind.BOOL;
        if (typeof value.value === 'number') return Number.isInteger(value.value) && !/[.eE]/.test(value.raw) ? ValueKind.INT_LITERAL : ValueKind.NUMBER;
        return ValueKind.OTHER;
    }
    if (value.type === 'UnaryExpression' && value.operator === '-' && value.argument.type === 'Literal') return kindOfLiteral(value.argument);
    if (value.type === 'TemplateLiteral') return ValueKind.STRING;
    if (value.type === 'NewExpression' && value.callee.type === 'Identifier') {
        if (value.callee.name === 'Map') return ValueKind.MAP;
        if (value.callee.name === 'Set') return ValueKind.SET;
        return ValueKind.OTHER;
    }
    if (value.type === 'ArrayExpression' || value.type === 'ObjectExpression') return ValueKind.OTHER;
    return ValueKind.UNKNOWN;
}

// ---------------------------------------------------------------------------------------------------
// Across files: what each top-level name is.

const DeclKind = { CLASS: 0, INTERFACE: 1, ENUM: 2, TYPE_ALIAS: 3, FUNCTION: 4, VARIABLE: 5 } as const;
type DeclKind = (typeof DeclKind)[keyof typeof DeclKind];

interface TopDecl {
    readonly kind : DeclKind;
    readonly node : Node;
    /** For a variable: its declarator (type and initialiser). */
    readonly declarator : Node | null;
}

interface ImportedName {
    /** The file it comes from, in the tree scanned, or '' if outside the files scanned. */
    readonly from : string;
    readonly imported : string;
}

interface FileFacts {
    readonly decls : Map<string, TopDecl>;
    readonly imports : Map<string, ImportedName>;
}

/** What every scanned file declares at its top level, and the kinds of every member name anywhere. */
class DialectIndex {
    readonly files = new Map<string, FileFacts>();
    /** Every enum's name, anywhere: an enum-typed value is an i32. */
    readonly enums = new Set<string>();
    /** The kinds each member name is declared with, anywhere (`#x` for a private one). */
    readonly memberKinds = new Map<string, Set<ValueKind>>();
    /** The kinds each function or method name returns, anywhere. */
    readonly returnKinds = new Map<string, Set<ValueKind>>();
    /** Every method name a class or interface declares, anywhere: `world.find(id)` is not an array's `find`. */
    readonly methodNames = new Set<string>();

    constructor(asts : ReadonlyMap<string, Node>) {
        const files = new Set(asts.keys());
        for (const [file, ast] of asts) {
            const facts : FileFacts = { decls: new Map(), imports: new Map() };
            this.files.set(file, facts);
            for (const statement of ast.body) {
                const decl = statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration'
                    ? statement.declaration ?? statement : statement;
                switch (decl.type) {
                    case 'ClassDeclaration': if (decl.id) facts.decls.set(decl.id.name, { kind: DeclKind.CLASS, node: decl, declarator: null }); break;
                    case 'TSInterfaceDeclaration': facts.decls.set(decl.id.name, { kind: DeclKind.INTERFACE, node: decl, declarator: null }); break;
                    case 'TSEnumDeclaration': facts.decls.set(decl.id.name, { kind: DeclKind.ENUM, node: decl, declarator: null }); break;
                    case 'TSTypeAliasDeclaration': facts.decls.set(decl.id.name, { kind: DeclKind.TYPE_ALIAS, node: decl, declarator: null }); break;
                    case 'FunctionDeclaration': if (decl.id) facts.decls.set(decl.id.name, { kind: DeclKind.FUNCTION, node: decl, declarator: null }); break;
                    case 'VariableDeclaration':
                        for (const declarator of decl.declarations) {
                            if (declarator.id.type === 'Identifier') facts.decls.set(declarator.id.name, { kind: DeclKind.VARIABLE, node: decl, declarator });
                        }
                        break;
                    case 'ImportDeclaration': {
                        const resolved = resolveSpecifier(file, decl.source.value, files);
                        for (const spec of decl.specifiers) {
                            const imported = spec.type === 'ImportSpecifier' ? nameOf(spec.imported) : '';
                            facts.imports.set(spec.local.name, { from: resolved.resolved && files.has(resolved.to) ? resolved.to : '', imported });
                        }
                        break;
                    }
                    default: break;
                }
            }
            walk(ast, (node) => {
                if (node.type === 'TSEnumDeclaration') this.enums.add(node.id.name);
            });
        }
        for (const ast of asts.values()) {
            walk(ast, (node) => this.#learnMember(node));
        }
    }

    #note(map : Map<string, Set<ValueKind>>, name : string, kind : ValueKind) : void {
        if (kind === ValueKind.UNKNOWN) return;
        let kinds = map.get(name);
        if (kinds === undefined) map.set(name, kinds = new Set());
        kinds.add(kind === ValueKind.INT_LITERAL ? ValueKind.INT : kind);
    }

    #learnMember(node : Node) : void {
        switch (node.type) {
            case 'PropertyDefinition': case 'TSAbstractPropertyDefinition': case 'TSPropertySignature': {
                const name = keyName(node.key);
                if (name === '') return;
                const type = node.typeAnnotation?.typeAnnotation ?? null;
                // An untyped `x = 0` is an i32 to asc today, but `untyped-field` makes it written out: most become `number`.
                const literal = kindOfLiteral(node.value ?? null);
                this.#note(this.memberKinds, name, type !== null ? kindOfType(type, this.enums) : literal === ValueKind.INT_LITERAL ? ValueKind.UNKNOWN : literal);
                return;
            }
            case 'Property': {
                // A literal's fields and its arrows' returns (`farewell: 'Bye'`, `batch: (n) => \`…\``).
                const name = node.computed ? '' : keyName(node.key);
                const value = node.value;
                if (name === '' || value.type === 'ObjectPattern' || value.type === 'ArrayPattern' || value.type === 'AssignmentPattern') return;
                if (value.type === 'ArrowFunctionExpression' || value.type === 'FunctionExpression') {
                    const returns = value.returnType?.typeAnnotation ?? null;
                    this.#note(this.returnKinds, name, returns !== null ? kindOfType(returns, this.enums) : value.expression ? kindOfLiteral(value.body) : ValueKind.UNKNOWN);
                } else {
                    const literal = kindOfLiteral(value);
                    this.#note(this.memberKinds, name, literal === ValueKind.INT_LITERAL ? ValueKind.NUMBER : literal);
                }
                return;
            }
            case 'VariableDeclarator': {
                // `const hidingIn = (zone : Zone) : string => …`: a function by another spelling.
                const init = node.init;
                if (node.id.type === 'Identifier' && init !== null && (init.type === 'ArrowFunctionExpression' || init.type === 'FunctionExpression')) {
                    const returns = init.returnType?.typeAnnotation ?? null;
                    this.#note(this.returnKinds, node.id.name, returns !== null ? kindOfType(returns, this.enums) : init.expression ? kindOfLiteral(init.body) : ValueKind.UNKNOWN);
                }
                return;
            }
            case 'TSParameterProperty': {
                const parameter = node.parameter.type === 'AssignmentPattern' ? node.parameter.left : node.parameter;
                if (parameter.type === 'Identifier') this.#note(this.memberKinds, parameter.name, kindOfType(parameter.typeAnnotation?.typeAnnotation ?? null, this.enums));
                return;
            }
            case 'MethodDefinition': case 'TSAbstractMethodDefinition': case 'TSMethodSignature': {
                const name = keyName(node.key);
                if (node.kind === 'method' && name !== '') this.methodNames.add(name);
                const returns = (node.value ?? node).returnType?.typeAnnotation ?? null;
                if (name === '' || returns === null) return;
                this.#note(node.kind === 'get' ? this.memberKinds : this.returnKinds, name, kindOfType(returns, this.enums));
                return;
            }
            case 'FunctionDeclaration':
                if (node.id && node.returnType) this.#note(this.returnKinds, node.id.name, kindOfType(node.returnType.typeAnnotation, this.enums));
                return;
            default: return;
        }
    }

    /** What a name in a file is, following one import. */
    declOf(file : string, name : string) : TopDecl | null {
        const facts = this.files.get(file);
        if (facts === undefined) return null;
        const own = facts.decls.get(name);
        if (own !== undefined) return own;
        const imported = facts.imports.get(name);
        if (imported === undefined || imported.from === '') return null;
        return this.files.get(imported.from)?.decls.get(imported.imported) ?? null;
    }

    /**
     * What a name in a type is: as `declOf`, or, for a name neither declared nor imported here (a type written in
     * another file, reached through a field or an alias declared there), the one declaration of that name in any file.
     */
    typeDeclOf(file : string, name : string) : TopDecl | null {
        const found = this.declOf(file, name);
        const facts = this.files.get(file);
        if (found !== null || facts === undefined || facts.imports.has(name)) return found;
        let only : TopDecl | null = null;
        for (const other of this.files.values()) {
            const decl = other.decls.get(name);
            if (decl === undefined) continue;
            if (only !== null) return null;
            only = decl;
        }
        return only;
    }

    /** The one kind every declaration of a member name agrees on, or UNKNOWN. */
    memberKind(name : string) : ValueKind {
        const kinds = this.memberKinds.get(name);
        return kinds !== undefined && kinds.size === 1 ? [...kinds][0] : ValueKind.UNKNOWN;
    }

    returnKind(name : string) : ValueKind {
        const kinds = this.returnKinds.get(name);
        return kinds !== undefined && kinds.size === 1 ? [...kinds][0] : ValueKind.UNKNOWN;
    }
}

function nameOf(node : Node) : string {
    return node.type === 'Identifier' ? node.name : node.type === 'Literal' ? String(node.value) : '';
}

/** A member's key as a name: `x`, `#x`, `'x'`; '' when computed from something else. */
function keyName(key : Node) : string {
    if (key.type === 'PrivateIdentifier') return `#${key.name}`;
    return nameOf(key);
}

/** Every node of a tree, parents first. */
function walk(node : Node, visit : (node : Node) => void) : void {
    visit(node);
    for (const key in node) {
        if (key === 'type' || key === 'start' || key === 'end') continue;
        const value = node[key];
        if (value === null || typeof value !== 'object') continue;
        if (Array.isArray(value)) {
            for (const child of value) if (child !== null && typeof child === 'object' && typeof child.type === 'string') walk(child, visit);
        } else if (typeof value.type === 'string') {
            walk(value, visit);
        }
    }
}

// ---------------------------------------------------------------------------------------------------
// Scopes.

const ScopeKind = { PROGRAM: 0, FUNCTION: 1, BLOCK: 2 } as const;
type ScopeKind = (typeof ScopeKind)[keyof typeof ScopeKind];
const BindingKind = { VAR: 0, LET: 1, CONST: 2, PARAM: 3, FUNCTION: 4, CLASS: 5, ENUM: 6, IMPORT: 7, CATCH: 8 } as const;
type BindingKind = (typeof BindingKind)[keyof typeof BindingKind];

interface Binding {
    readonly name : string;
    readonly kind : BindingKind;
    readonly scope : Scope;
    /** The written type, if any. */
    readonly type : Node | null;
    /** The initialiser or default, if any. */
    readonly init : Node | null;
    /** A `let`/`var` declared in a `for` header. */
    readonly forCounter : boolean;
}

/** A function (or a class field's initialiser) on the way down: what it captures. */
interface Frame {
    readonly node : Node;
    readonly isArrow : boolean;
    /** A method's function, a field initialiser or a static block: never reported, only a `this` boundary. */
    readonly isMember : boolean;
    /** The names it reads from enclosing functions, with `this`, `super` and `arguments` of an enclosing one. */
    readonly captured : Set<string>;
}

class Scope {
    readonly names = new Map<string, Binding>();

    readonly parent : Scope | null;
    readonly kind : ScopeKind;
    readonly frame : Frame | null;

    constructor(parent : Scope | null, kind : ScopeKind, frame : Frame | null) {
        this.parent = parent;
        this.kind = kind;
        this.frame = frame;
    }

    lookup(name : string) : Binding | null {
        const found = this.names.get(name);
        if (found !== undefined) return found;
        return this.parent === null ? null : this.parent.lookup(name);
    }

    get functionScope() : Scope {
        return this.kind === ScopeKind.BLOCK && this.parent !== null ? this.parent.functionScope : this;
    }
}

/** A class on the way down: its methods, for method references. */
interface ClassFrame {
    readonly node : Node;
    readonly methods : Set<string>;
}

// ---------------------------------------------------------------------------------------------------
// One file.

class FileScan {
    readonly findings : DialectFinding[] = [];
    readonly #file : string;
    readonly #source : string;
    readonly #index : DialectIndex;
    readonly #lineStarts : number[] = [0];
    readonly #lines : string[];
    /** Identifiers that declare a name, rather than read one. */
    readonly #bindingIds = new Set<Node>();
    /** Function bodies, whose names go in the function's own scope. */
    readonly #functionBodies = new Set<Node>();
    readonly #frames : Frame[] = [];
    readonly #classes : ClassFrame[] = [];
    /** The nodes from the program down to the one being visited, and the key each hangs from. */
    readonly #ancestors : Node[] = [];
    readonly #keys : string[] = [];
    #scope : Scope;
    #typeDepth = 0;
    #patternDepth = 0;
    /** Heuristic sites already reported, so a narrowing is told once. */
    readonly #reported = new Set<string>();
    /** `let n = 0`s with no type, by their binding: their declarators. */
    readonly #intLets = new Map<Binding, Node>();

    constructor(file : string, source : string, index : DialectIndex) {
        this.#file = file;
        this.#source = source;
        this.#index = index;
        this.#lines = source.split('\n');
        for (let k = 0; k < source.length; k++) if (source.charCodeAt(k) === 10) this.#lineStarts.push(k + 1);
        this.#scope = new Scope(null, ScopeKind.PROGRAM, null);
    }

    run(ast : Node) : DialectFinding[] {
        this.#ancestors.push(ast);
        this.#keys.push('');
        this.#declareStatements(ast.body, this.#scope);
        for (const statement of ast.body) this.#visit(statement, ast, 'body');
        return this.findings;
    }

    // ---- Reporting ----

    #lineOf(offset : number) : number {
        let lo = 0;
        let hi = this.#lineStarts.length - 1;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (this.#lineStarts[mid] <= offset) lo = mid;
            else hi = mid - 1;
        }
        return lo + 1;
    }

    #add(rule : DialectRule, node : Node, detail = '') : void {
        const line = this.#lineOf(node.start);
        const text = this.#lines[line - 1].trim();
        this.findings.push({ file: this.#file, line, rule, text: text.length > 200 ? `${text.slice(0, 197)}...` : text, detail });
    }

    /** Reports once per rule and key (a narrowing site, a closure). */
    #addOnce(rule : DialectRule, node : Node, key : string, detail = '') : void {
        const id = `${rule}|${key}`;
        if (this.#reported.has(id)) return;
        this.#reported.add(id);
        this.#add(rule, node, detail);
    }

    #text(node : Node) : string {
        return this.#source.slice(node.start, node.end);
    }

    // ---- Declarations ----

    #declare(scope : Scope, id : Node, kind : BindingKind, type : Node | null, init : Node | null, forCounter = false) : void {
        this.#bindingIds.add(id);
        if (id.name === 'of') this.#add(DialectRule.IDENTIFIER_OF, id);
        scope.names.set(id.name, { name: id.name, kind, scope, type, init, forCounter });
    }

    /** Declares every name a pattern binds (`x`, `{ a, b : c }`, `[d, ...e]`, `f = 1`). */
    #declarePattern(scope : Scope, pattern : Node, kind : BindingKind, init : Node | null, forCounter = false) : void {
        switch (pattern.type) {
            case 'Identifier': this.#declare(scope, pattern, kind, pattern.typeAnnotation?.typeAnnotation ?? null, init, forCounter); return;
            case 'AssignmentPattern': this.#declarePattern(scope, pattern.left, kind, pattern.right, forCounter); return;
            case 'RestElement': this.#declarePattern(scope, pattern.argument, kind, null); return;
            case 'TSParameterProperty': this.#declarePattern(scope, pattern.parameter, kind, init); return;
            case 'ObjectPattern':
                for (const property of pattern.properties) this.#declarePattern(scope, property.type === 'RestElement' ? property : property.value, kind, null);
                return;
            case 'ArrayPattern':
                for (const element of pattern.elements) if (element !== null) this.#declarePattern(scope, element, kind, null);
                return;
            default: return;
        }
    }

    #declareVariables(declaration : Node, scope : Scope, forCounter : boolean) : void {
        const kind = declaration.kind === 'const' ? BindingKind.CONST : declaration.kind === 'var' ? BindingKind.VAR : BindingKind.LET;
        const target = kind === BindingKind.VAR ? scope.functionScope : scope;
        for (const declarator of declaration.declarations) this.#declarePattern(target, declarator.id, kind, declarator.init, forCounter);
    }

    /** Hoists what a list of statements declares into its scope, so a closure may read a name declared below it. */
    #declareStatements(statements : readonly Node[], scope : Scope) : void {
        for (const statement of statements) {
            const decl = (statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration') && statement.declaration
                ? statement.declaration : statement;
            switch (decl.type) {
                case 'VariableDeclaration': this.#declareVariables(decl, scope, false); break;
                case 'FunctionDeclaration': if (decl.id) this.#declare(scope, decl.id, BindingKind.FUNCTION, null, null); break;
                case 'ClassDeclaration': if (decl.id) this.#declare(scope, decl.id, BindingKind.CLASS, null, null); break;
                case 'TSEnumDeclaration': this.#declare(scope, decl.id, BindingKind.ENUM, null, null); break;
                case 'ImportDeclaration':
                    for (const spec of decl.specifiers) this.#declare(scope, spec.local, BindingKind.IMPORT, null, null);
                    break;
                default: break;
            }
        }
    }

    // ---- The walk ----

    #visitChildren(node : Node) : void {
        for (const key in node) {
            if (key === 'type' || key === 'start' || key === 'end') continue;
            const value = node[key];
            if (value === null || typeof value !== 'object') continue;
            if (Array.isArray(value)) {
                for (const child of value) if (child !== null && typeof child === 'object' && typeof child.type === 'string') this.#visit(child, node, key);
            } else if (typeof value.type === 'string') {
                this.#visit(value, node, key);
            }
        }
    }

    #visit(node : Node, parent : Node, key : string) : void {
        const isType = isTypeNode(node.type);
        if (isType) this.#typeDepth++;
        const outerScope = this.#scope;
        let frame : Frame | null = null;
        let classFrame : ClassFrame | null = null;
        let isPattern = false;
        this.#ancestors.push(node);
        this.#keys.push(key);

        if (this.#enter(node, parent, key)) {
            // Scopes and frames.
            if (FUNCTION_TYPES.has(node.type)) {
                frame = this.#enterFunction(node, parent, key);
            } else if ((node.type === 'PropertyDefinition' || node.type === 'AccessorProperty') && node.value !== null) {
                frame = { node, isArrow: false, isMember: true, captured: new Set() };
                this.#frames.push(frame);
            } else if (node.type === 'StaticBlock') {
                frame = { node, isArrow: false, isMember: true, captured: new Set() };
                this.#frames.push(frame);
                this.#scope = new Scope(this.#scope, ScopeKind.FUNCTION, frame);
                this.#declareStatements(node.body, this.#scope);
            } else if (node.type === 'BlockStatement') {
                if (this.#functionBodies.has(node)) this.#declareStatements(node.body, this.#scope);
                else {
                    this.#scope = new Scope(this.#scope, ScopeKind.BLOCK, null);
                    this.#declareStatements(node.body, this.#scope);
                }
            } else if (node.type === 'ForStatement' || node.type === 'ForInStatement' || node.type === 'ForOfStatement') {
                this.#scope = new Scope(this.#scope, ScopeKind.BLOCK, null);
                const head = node.type === 'ForStatement' ? node.init : node.left;
                if (head !== null && head.type === 'VariableDeclaration') this.#declareVariables(head, this.#scope, node.type === 'ForStatement');
            } else if (node.type === 'SwitchStatement') {
                this.#scope = new Scope(this.#scope, ScopeKind.BLOCK, null);
                for (const each of node.cases) this.#declareStatements(each.consequent, this.#scope);
            } else if (node.type === 'CatchClause') {
                this.#scope = new Scope(this.#scope, ScopeKind.BLOCK, null);
                if (node.param !== null) this.#declarePattern(this.#scope, node.param, BindingKind.CATCH, null);
            } else if (node.type === 'TSModuleBlock') {
                this.#scope = new Scope(this.#scope, ScopeKind.BLOCK, null);
                this.#declareStatements(node.body, this.#scope);
            } else if (node.type === 'ClassBody') {
                classFrame = { node: parent, methods: new Set() };
                for (const member of node.body) {
                    if ((member.type === 'MethodDefinition' || member.type === 'TSAbstractMethodDefinition') && member.kind === 'method') {
                        const name = keyName(member.key);
                        if (name !== '') classFrame.methods.add(name);
                    }
                }
                this.#classes.push(classFrame);
            } else if (node.type === 'ObjectPattern' || node.type === 'ArrayPattern') {
                isPattern = true;
                this.#patternDepth++;
            }

            this.#visitChildren(node);

            if (isPattern) this.#patternDepth--;
            if (classFrame !== null) this.#classes.pop();
            if (frame !== null) {
                this.#frames.pop();
                this.#leaveFrame(frame, parent, key);
            }
        }
        this.#ancestors.pop();
        this.#keys.pop();
        this.#scope = outerScope;
        if (isType) this.#typeDepth--;
    }

    #enterFunction(node : Node, parent : Node, key : string) : Frame {
        const isMethod = key === 'value' && (parent.type === 'MethodDefinition' || parent.type === 'TSAbstractMethodDefinition');
        const frame : Frame = { node, isArrow: node.type === 'ArrowFunctionExpression', isMember: isMethod, captured: new Set() };
        this.#frames.push(frame);
        this.#scope = new Scope(this.#scope, ScopeKind.FUNCTION, frame);
        if (node.type === 'FunctionExpression' && node.id) this.#declare(this.#scope, node.id, BindingKind.FUNCTION, null, null);
        for (const param of node.params) this.#declarePattern(this.#scope, param, BindingKind.PARAM, null);
        if (node.body !== null && node.body.type === 'BlockStatement') this.#functionBodies.add(node.body);
        return frame;
    }

    /** Reports a closure that captured something, as it is left. */
    #leaveFrame(frame : Frame, parent : Node, key : string) : void {
        if (frame.isMember) return;
        const node = frame.node;
        // A function declared at the top of the module (or exported there) is not a closure.
        if (node.type === 'FunctionDeclaration' && (parent.type === 'Program' || parent.type.startsWith('Export'))) return;
        if (frame.captured.size === 0) return;
        const names = [...frame.captured].sort();
        const toLoop = key === 'arguments' && parent.type === 'CallExpression' && parent.callee.type === 'MemberExpression'
            && !parent.callee.computed && LOOP_METHODS.has(nameOf(parent.callee.property));
        this.#add(toLoop ? DialectRule.CLOSURE_ARRAY_METHOD : DialectRule.CAPTURING_CLOSURE, node, `captures ${names.join(', ')}`);
    }

    /** The checks as a node is reached. False skips its children (the JavaScript-only branch of an `ASC_TARGET` test). */
    #enter(node : Node, parent : Node, key : string) : boolean {
        switch (node.type) {
            case 'Identifier': this.#identifier(node, parent, key); return true;
            case 'PrivateIdentifier': this.#add(DialectRule.HASH_PRIVATE, node); return true;
            case 'ThisExpression': this.#capturesOwner('this'); return true;
            case 'Super': this.#capturesOwner('super'); return true;
            case 'ImportDeclaration':
                if (node.importKind === 'type' || node.specifiers.some((spec : Node) => spec.importKind === 'type')) this.#add(DialectRule.IMPORT_TYPE, node);
                this.#checkAlias(node);
                return true;
            case 'ExportNamedDeclaration':
                if ((node.exportKind === 'type' && node.declaration === null) || node.specifiers.some((spec : Node) => spec.exportKind === 'type')) this.#add(DialectRule.IMPORT_TYPE, node);
                if (node.declaration?.type === 'TSTypeAliasDeclaration') this.#add(DialectRule.EXPORTED_TYPE_ALIAS, node, this.#aliasKind(node.declaration.typeAnnotation));
                this.#checkAlias(node);
                return true;
            case 'ExportAllDeclaration':
                if (node.exportKind === 'type') this.#add(DialectRule.IMPORT_TYPE, node);
                this.#checkAlias(node);
                return true;
            case 'ExportDefaultDeclaration': this.#add(DialectRule.DEFAULT_EXPORT, node); return true;
            case 'TSImportType': this.#add(DialectRule.IMPORT_TYPE, node); return true;
            case 'ImportExpression': this.#add(DialectRule.ASYNC_AWAIT, node); return true;
            case 'AwaitExpression': this.#add(DialectRule.ASYNC_AWAIT, node); return true;
            case 'ForOfStatement': this.#add(DialectRule.FOR_OF, node); return true;
            case 'ForInStatement': this.#add(DialectRule.FOR_IN, node); return true;
            case 'ForStatement': this.#forHeader(node); return true;
            case 'TryStatement': this.#add(DialectRule.TRY_CATCH, node); return true;
            case 'LabeledStatement': this.#add(DialectRule.LABELLED, node); return true;
            case 'StaticBlock': this.#add(DialectRule.STATIC_BLOCK, node); return true;
            case 'TSDeclareFunction': this.#add(DialectRule.OVERLOAD, node); return true;
            case 'ClassExpression': this.#add(DialectRule.LOCAL_CLASS, node); return true;
            case 'ClassDeclaration':
                if (this.#scope.kind !== ScopeKind.PROGRAM) this.#add(DialectRule.LOCAL_CLASS, node);
                return true;
            case 'FunctionDeclaration': case 'FunctionExpression': case 'ArrowFunctionExpression': this.#function(node, parent, key); return true;
            case 'MethodDefinition': case 'TSAbstractMethodDefinition': this.#method(node); return true;
            case 'PropertyDefinition': case 'TSAbstractPropertyDefinition': case 'AccessorProperty': this.#field(node); return true;
            case 'TSPropertySignature':
                if (node.optional) this.#add(DialectRule.OPTIONAL_MEMBER, node);
                if (node.computed) this.#add(DialectRule.COMPUTED_KEY, node);
                return true;
            case 'TSMethodSignature':
                if (node.optional) this.#add(DialectRule.OPTIONAL_MEMBER, node);
                if (node.computed) this.#add(DialectRule.COMPUTED_KEY, node);
                if (node.kind === 'get' || node.kind === 'set') this.#add(DialectRule.INTERFACE_ACCESSOR, node);
                this.#optionalParams(node.params);
                return true;
            case 'TSFunctionType': this.#optionalParams(node.params); return true;
            case 'Property': this.#property(node, parent); return true;
            case 'ObjectExpression': this.#objectLiteral(node); return true;
            case 'ObjectPattern': case 'ArrayPattern':
                if (this.#patternDepth === 0) this.#add(DialectRule.DESTRUCTURING, node);
                return true;
            case 'SpreadElement': this.#add(DialectRule.SPREAD_REST, node); return true;
            case 'RestElement':
                if (this.#patternDepth === 0) this.#add(DialectRule.SPREAD_REST, node);
                return true;
            case 'MemberExpression': this.#member(node, parent, key); return true;
            case 'CallExpression': this.#call(node, parent); return true;
            case 'NewExpression':
                if (node.callee.type === 'Identifier' && (node.callee.name === 'Map' || node.callee.name === 'Set')
                    && this.#scope.lookup(node.callee.name) === null && node.arguments.length > 0) this.#add(DialectRule.COLLECTION_INIT, node);
                return true;
            case 'LogicalExpression':
                if (node.operator === '??') this.#add(DialectRule.NULLISH, node);
                if (node.operator === '&&') this.#narrowingIn(node.left, [node.right], node);
                return true;
            case 'AssignmentExpression': this.#assignment(node); return true;
            case 'BinaryExpression': this.#binary(node); return true;
            case 'UnaryExpression':
                if (node.operator === 'typeof') this.#add(DialectRule.TYPEOF, node);
                if (node.operator === 'delete') this.#add(DialectRule.IN_DELETE, node);
                return true;
            case 'Literal':
                if (node.regex !== undefined && node.regex !== null) this.#add(DialectRule.REGEX_LITERAL, node);
                return true;
            case 'TemplateLiteral':
                for (const expression of node.expressions) this.#checkPrinted(expression);
                return true;
            case 'IfStatement': return this.#ifStatement(node, parent, key);
            case 'ConditionalExpression': this.#narrowingIn(node.test, [node.consequent], node); return true;
            case 'VariableDeclarator': this.#declarator(node, parent); return true;
            case 'TSAsExpression': case 'TSTypeAssertion':
                if (node.typeAnnotation.type === 'TSTypeReference' && INT_TYPE_NAMES.has(nameOf(node.typeAnnotation.typeName))) this.#add(DialectRule.CAST_TO_INT, node);
                return true;
            case 'TSSatisfiesExpression': this.#add(DialectRule.RECORD_MAPPED, node); return true;
            case 'TSEnumDeclaration':
                if (node.body.members.some((member : Node) => (member.initializer ?? null) !== null && (member.initializer.type === 'TemplateLiteral'
                    || (member.initializer.type === 'Literal' && typeof member.initializer.value === 'string')))) this.#add(DialectRule.STRING_ENUM, node);
                return true;
            // ---- Types ----
            case 'TSUnionType': this.#union(node); return true;
            case 'TSIntersectionType': this.#add(DialectRule.INTERSECTION_TYPE, node); return true;
            case 'TSLiteralType':
                if (parent.type === 'TSTypeAnnotation' || parent.type === 'TSTypeAliasDeclaration' || parent.type === 'TSArrayType') this.#add(DialectRule.LITERAL_TYPE, node);
                return true;
            case 'TSTypeLiteral': this.#add(DialectRule.TYPE_LITERAL, node); return true;
            case 'TSUndefinedKeyword': this.#add(DialectRule.UNDEFINED, node); return true;
            case 'TSAnyKeyword': case 'TSUnknownKeyword': case 'TSObjectKeyword': this.#add(DialectRule.ANY_UNKNOWN, node); return true;
            case 'TSBigIntKeyword': case 'TSSymbolKeyword': this.#add(DialectRule.BANNED_TYPE, node); return true;
            case 'TSTupleType': this.#add(DialectRule.TUPLE, node); return true;
            case 'TSTypeReference': {
                const name = node.typeName.type === 'Identifier' ? node.typeName.name : '';
                // A name the file declares or imports is the game's own (a `Node` of a maze), not the library's.
                const isOwn = name !== '' && (this.#index.declOf(this.#file, name) !== null || this.#index.files.get(this.#file)?.imports.has(name) === true);
                if (RECORD_MAPPED_NAMES.has(name) && !isOwn) this.#add(DialectRule.RECORD_MAPPED, node);
                else if (BANNED_TYPE_NAMES.has(name) && !isOwn) this.#add(DialectRule.BANNED_TYPE, node);
                return true;
            }
            case 'TSMappedType': case 'TSConditionalType': case 'TSIndexedAccessType': case 'TSIndexSignature': case 'TSTemplateLiteralType':
                this.#add(DialectRule.RECORD_MAPPED, node);
                return true;
            case 'TSTypeOperator':
                if (node.operator !== 'readonly') this.#add(DialectRule.RECORD_MAPPED, node);
                return true;
            case 'TSTypeQuery': this.#add(DialectRule.TYPEOF, node); return true;
            case 'TSConstructorType': this.#add(DialectRule.CLASS_AS_VALUE, node); return true;
            default: return true;
        }
    }

    // ---- Names ----

    /** Whether an identifier here reads a name (rather than naming a member, a label or a key). */
    #isReference(parent : Node, key : string) : boolean {
        switch (parent.type) {
            case 'MemberExpression': return key !== 'property' || parent.computed;
            case 'Property': return key !== 'key' || parent.computed;
            case 'MethodDefinition': case 'PropertyDefinition': case 'AccessorProperty':
            case 'TSAbstractMethodDefinition': case 'TSAbstractPropertyDefinition': case 'TSAbstractAccessorProperty':
                return key !== 'key' || parent.computed;
            case 'LabeledStatement': case 'BreakStatement': case 'ContinueStatement': case 'MetaProperty':
            case 'ImportSpecifier': case 'ImportDefaultSpecifier': case 'ImportNamespaceSpecifier': case 'ImportAttribute':
            case 'ExportAllDeclaration': case 'TSModuleDeclaration':
                return false;
            case 'ExportSpecifier': return key === 'local';
            case 'TSEnumMember': return key !== 'id';
            default: return true;
        }
    }

    #identifier(node : Node, parent : Node, key : string) : void {
        if (this.#bindingIds.has(node) || this.#typeDepth > 0 || !this.#isReference(parent, key)) return;
        // A shorthand property's key is the same name as its value: read once.
        if (parent.type === 'Property' && parent.shorthand && key === 'key') return;
        const name = node.name;
        const crossed : Frame[] = [];
        let found : Binding | null = null;
        for (let scope : Scope | null = this.#scope; scope !== null; scope = scope.parent) {
            const binding = scope.names.get(name);
            if (binding !== undefined) {
                found = binding;
                break;
            }
            if (scope.kind === ScopeKind.FUNCTION && scope.frame !== null) crossed.push(scope.frame);
        }
        if (found === null) {
            this.#global(node, parent, key);
            return;
        }
        if (found.scope.kind !== ScopeKind.PROGRAM) {
            for (const frame of crossed) frame.captured.add(name);
        }
        if (this.#isClass(found, name)) this.#classUse(node, parent, key);
    }

    #isClass(binding : Binding, name : string) : boolean {
        if (binding.kind === BindingKind.CLASS) return true;
        if (binding.kind !== BindingKind.IMPORT) return false;
        return this.#index.declOf(this.#file, name)?.kind === DeclKind.CLASS;
    }

    /** A class's name used anywhere but `new X`, `X.member`, `instanceof X` or `extends X`. */
    #classUse(node : Node, parent : Node, key : string) : void {
        if (parent.type === 'NewExpression' && key === 'callee') return;
        if (parent.type === 'MemberExpression' && key === 'object') return;
        if (parent.type === 'BinaryExpression' && parent.operator === 'instanceof' && key === 'right') return;
        if ((parent.type === 'ClassDeclaration' || parent.type === 'ClassExpression') && key === 'superClass') return;
        if (parent.type === 'ExportSpecifier' || parent.type === 'TSInstantiationExpression') return;
        this.#add(DialectRule.CLASS_AS_VALUE, node, node.name);
    }

    /** A name no declaration in the file answers: a global. */
    #global(node : Node, parent : Node, key : string) : void {
        const name = node.name;
        if (name === 'undefined') {
            this.#add(DialectRule.UNDEFINED, node);
            return;
        }
        if (name === 'arguments') {
            this.#capturesOwner(name);
            return;
        }
        if (parent.type === 'CallExpression' && key === 'callee' && CONVERSION_CALLS.has(name)) {
            this.#add(DialectRule.BANNED_GLOBAL, node, `${name}(`);
            return;
        }
        if (name === 'Symbol' && parent.type === 'MemberExpression' && key === 'object') {
            this.#add(DialectRule.SYMBOL_ITERATOR, parent);
            return;
        }
        if (BANNED_TYPE_VALUES.has(name)) this.#add(DialectRule.BANNED_TYPE, node, name);
        else if (BANNED_GLOBALS.has(name)) this.#add(DialectRule.BANNED_GLOBAL, node, name);
    }

    /** `this`, `super` or `arguments`: every arrow between here and the function that owns it captures it. */
    #capturesOwner(name : string) : void {
        if (this.#typeDepth > 0) return;
        for (let k = this.#frames.length - 1; k >= 0; k--) {
            const frame = this.#frames[k];
            if (!frame.isArrow) return;
            frame.captured.add(name);
        }
    }

    #checkAlias(node : Node) : void {
        const specifier = node.source?.value;
        if (typeof specifier === 'string' && (specifier.startsWith('@sim/') || specifier.startsWith('@contract/'))) this.#add(DialectRule.ALIAS_IMPORT, node, specifier);
    }

    // ---- Functions, methods and fields ----

    #optionalParams(params : readonly Node[]) : void {
        for (const param of params) {
            const inner = param.type === 'TSParameterProperty' ? param.parameter : param;
            if (inner.type === 'Identifier' && inner.optional) this.#add(DialectRule.OPTIONAL_MEMBER, inner);
        }
    }

    #untypedParams(params : readonly Node[]) : void {
        for (const param of params) {
            let inner = param.type === 'TSParameterProperty' ? param.parameter : param;
            if (inner.type === 'AssignmentPattern') inner = inner.left;
            if ((inner.type === 'Identifier' || inner.type === 'RestElement' || inner.type === 'ObjectPattern' || inner.type === 'ArrayPattern') && !inner.typeAnnotation) {
                this.#add(DialectRule.UNTYPED_PARAM, inner);
            }
        }
    }

    #function(node : Node, parent : Node, key : string) : void {
        if (node.async) this.#add(DialectRule.ASYNC_AWAIT, node);
        if (node.generator) this.#add(DialectRule.GENERATOR, node);
        if (node.type === 'ArrowFunctionExpression' && node.typeParameters) this.#add(DialectRule.GENERIC_ARROW, node);
        this.#optionalParams(node.params);
        const isMember = key === 'value' && (CLASS_MEMBERS.has(parent.type) || parent.type === 'Property');
        if (isMember) return;
        // A function declaration, or a function kept in a variable with no type: asc infers neither its return nor its parameters.
        const standalone = node.type === 'FunctionDeclaration'
            || (parent.type === 'VariableDeclarator' && key === 'init' && !parent.id.typeAnnotation);
        if (!standalone) return;
        if (!node.returnType) this.#add(DialectRule.MISSING_RETURN_TYPE, node);
        this.#untypedParams(node.params);
    }

    #method(node : Node) : void {
        if (node.optional) this.#add(DialectRule.OPTIONAL_MEMBER, node);
        if (node.computed) this.#add(DialectRule.COMPUTED_KEY, node);
        const value = node.value;
        if (node.type === 'MethodDefinition' && value.type === 'TSEmptyBodyFunctionExpression') this.#add(DialectRule.OVERLOAD, node);
        if ((node.kind === 'method' || node.kind === 'get') && !value.returnType) this.#add(DialectRule.MISSING_RETURN_TYPE, node);
        if (value.type === 'TSEmptyBodyFunctionExpression') this.#optionalParams(value.params);
        this.#untypedParams(value.params);
    }

    #field(node : Node) : void {
        if (node.optional) this.#add(DialectRule.OPTIONAL_MEMBER, node);
        if (node.computed) this.#add(DialectRule.COMPUTED_KEY, node);
        if (node.declare || node.type === 'TSAbstractPropertyDefinition') this.#add(DialectRule.AMBIENT_FIELD, node);
        else if (!node.typeAnnotation) this.#add(DialectRule.UNTYPED_FIELD, node);
    }

    #forHeader(node : Node) : void {
        const init = node.init;
        if (init === null || init.type !== 'VariableDeclaration') return;
        for (const declarator of init.declarations) {
            const type = declarator.id.typeAnnotation?.typeAnnotation ?? null;
            if (type !== null && kindOfType(type, this.#index.enums) === ValueKind.NUMBER && declarator.id.type === 'Identifier'
                && readsAsIndex(node.body, declarator.id.name)) this.#add(DialectRule.NUMBER_INDEX, declarator, 'a counter typed number');
        }
    }

    // ---- Objects ----

    #property(node : Node, parent : Node) : void {
        if (parent.type !== 'ObjectExpression') return;
        if (node.computed) this.#add(DialectRule.COMPUTED_KEY, node);
        if (node.kind === 'get' || node.kind === 'set') this.#add(DialectRule.GETTER_IN_LITERAL, node);
        else if (node.method) this.#add(DialectRule.OBJECT_LITERAL_METHOD, node);
    }

    /**
     * An object literal is fine for a class with no constructor, typed as that class (alone, nested,
     * in an array, returned or passed). It is certain trouble for an interface or a class with a
     * constructor, and a guess anywhere the scanner can't see the type.
     */
    #objectLiteral(node : Node) : void {
        const at = this.#ancestors.length - 1;
        const type = this.#contextType(at);
        const judged = type === null ? null : this.#judgeLiteralType(type, 0);
        if (judged === null) this.#add(this.#isInUntypedVariable(at) ? DialectRule.UNTYPED_LITERAL : DialectRule.OBJECT_LITERAL, node);
        else if (judged !== true) this.#add(judged, node);
    }

    /** Whether the expression at `ancestors[at]` is what a variable with no type is set to (`const x = { … }`, or one branch of a `?:`). */
    #isInUntypedVariable(at : number) : boolean {
        for (let k = at; k >= 1; k--) {
            const parent = this.#ancestors[k - 1];
            const key = this.#keys[k];
            if (parent.type === 'VariableDeclarator') return key === 'init' && parent.id.type === 'Identifier' && !parent.id.typeAnnotation;
            if (!((parent.type === 'ConditionalExpression' && key !== 'test') || parent.type === 'LogicalExpression' || parent.type === 'TSNonNullExpression')) return false;
        }
        return false;
    }

    /**
     * The type the expression at `ancestors[at]` is written for, from where it stands (a typed variable,
     * field, default, cast or return, an element of a typed array, a field of a typed literal); null
     * where the scanner can't tell.
     */
    #contextType(at : number) : Node | null {
        if (at < 1) return null;
        const parent = this.#ancestors[at - 1];
        const key = this.#keys[at];
        switch (parent.type) {
            case 'VariableDeclarator': return key === 'init' ? parent.id.typeAnnotation?.typeAnnotation ?? null : null;
            case 'TSAsExpression': case 'TSTypeAssertion': case 'TSSatisfiesExpression': return parent.typeAnnotation;
            case 'PropertyDefinition': return parent.typeAnnotation?.typeAnnotation ?? null;
            case 'AssignmentPattern': return parent.left.typeAnnotation?.typeAnnotation ?? null;
            case 'ReturnStatement': return this.#returnTypeHere();
            case 'ArrowFunctionExpression': return key === 'body' ? parent.returnType?.typeAnnotation ?? null : null;
            case 'ConditionalExpression': return key === 'test' ? null : this.#contextType(at - 1);
            case 'LogicalExpression': case 'TSNonNullExpression': return this.#contextType(at - 1);
            case 'ArrayExpression': {
                const array = this.#contextType(at - 1);
                return array === null ? null : this.#elementType(array, 0);
            }
            case 'Property': {
                // A field of a literal written for a class: that field's type.
                const literal = this.#ancestors[at - 2];
                if (key !== 'value' || parent.computed || literal === undefined || literal.type !== 'ObjectExpression') return null;
                const outer = this.#contextType(at - 2);
                const owner = outer === null ? null : this.#classOf(outer, 0);
                return owner === null ? null : this.#fieldType(owner, keyName(parent.key), 0);
            }
            case 'AssignmentExpression': return key === 'right' ? this.#typeOfTarget(parent.left) : null;
            case 'CallExpression': return key === 'arguments' ? this.#argumentType(parent.callee, parent.arguments.indexOf(this.#ancestors[at])) : null;
            default: return null;
        }
    }

    /**
     * The type of a call's argument where the scanner can see it: `items.push({ … })` (an element of the array's
     * type), `map.set(key, { … })` (the Map's value type), a method of a class the receiver's type names, or a
     * function declared at the top of a module.
     */
    #argumentType(callee : Node, index : number) : Node | null {
        if (callee.type === 'Identifier') {
            const decl = this.#index.declOf(this.#file, callee.name);
            return decl !== null && decl.kind === DeclKind.FUNCTION ? parameterType(decl.node, index) : null;
        }
        if (callee.type !== 'MemberExpression' || callee.computed) return null;
        const name = nameOf(callee.property);
        const receiver = this.#typeOfTarget(callee.object);
        if (receiver === null) return null;
        if (name === 'push' || name === 'unshift') return this.#elementType(receiver, 0);
        if (name === 'set' && index === 1 && receiver.type === 'TSTypeReference' && receiver.typeName.type === 'Identifier'
            && (receiver.typeName.name === 'Map') && receiver.typeArguments?.params.length === 2) return receiver.typeArguments.params[1];
        const owner = this.#classOf(receiver, 0);
        const method = owner === null ? null : methodNode(owner, name);
        return method === null ? null : parameterType(method.value, index);
    }

    /**
     * The type of a local or of a field of the class being walked (`items`, `this.items`, `this.#items`):
     * as written, or as its initialiser makes plain (`new Map<K, V>()`, `xs.map<T>(…)`, `xs.slice()`).
     */
    #typeOfTarget(target : Node, depth = 0) : Node | null {
        if (depth > 6) return null;
        if (target.type === 'Identifier') {
            const binding = this.#scope.lookup(target.name);
            if (binding === null) return null;
            if (binding.kind === BindingKind.IMPORT) {
                // An imported `const` or `let`: the type written where it is declared.
                const decl = this.#index.declOf(this.#file, binding.name);
                return decl === null || decl.declarator === null ? null : decl.declarator.id.typeAnnotation?.typeAnnotation ?? null;
            }
            if (binding.type !== null || (binding.kind !== BindingKind.CONST && binding.kind !== BindingKind.LET)) return binding.type;
            // `const fight = this.fight`: the type of what it was set from.
            const init = binding.init;
            return init !== null && (init.type === 'Identifier' || init.type === 'MemberExpression') ? this.#typeOfTarget(init, depth + 1) : this.#typeOfInit(init, depth);
        }
        if (target.type !== 'MemberExpression') return null;
        if (target.object.type !== 'ThisExpression') {
            // `rows[i]` and `quarter.nooks`: an element, or a field of the class the object's type names.
            const object = this.#typeOfTarget(target.object, depth + 1);
            if (object === null) return null;
            if (target.computed) return this.#elementType(object, 0);
            const owner = this.#classOf(object, 0);
            return owner === null ? null : this.#fieldType(owner, keyName(target.property), 0);
        }
        if (target.computed) return null;
        const owner = this.#classes[this.#classes.length - 1];
        const field = owner === undefined ? null : fieldNode(owner.node, keyName(target.property));
        return field === null ? null : field.typeAnnotation?.typeAnnotation ?? this.#typeOfInit(field.value, depth);
    }

    /** The type an initialiser makes plain, as a type node: `new X<T>()`, `xs.map<T>(…)`, or an array method keeping `xs`'s type. */
    #typeOfInit(init : Node | null, depth : number) : Node | null {
        if (init === null) return null;
        if (init.type === 'NewExpression' && init.callee.type === 'Identifier') {
            return { type: 'TSTypeReference', start: init.start, end: init.end, typeName: init.callee, typeArguments: init.typeArguments ?? null };
        }
        if (init.type !== 'CallExpression' || init.callee.type !== 'MemberExpression' || init.callee.computed) return null;
        const name = nameOf(init.callee.property);
        if (name === 'map' && init.typeArguments?.params.length === 1) return { type: 'TSArrayType', start: init.start, end: init.end, elementType: init.typeArguments.params[0] };
        if (KEEPS_ARRAY_TYPE.has(name)) return this.#typeOfTarget(init.callee.object, depth + 1);
        return null;
    }

    /** The kind of the elements of an array, if its type can be seen. */
    #elementKind(array : Node) : ValueKind {
        const type = this.#typeOfTarget(array);
        const element = type === null ? null : this.#elementType(type, 0);
        return element === null ? ValueKind.UNKNOWN : kindOfType(element, this.#index.enums);
    }

    /** The kind of a Map's values, if its type can be seen. */
    #mapValueKind(map : Node) : ValueKind {
        const type = this.#typeOfTarget(map);
        if (type === null || type.type !== 'TSTypeReference' || type.typeName.type !== 'Identifier' || (type.typeName.name !== 'Map' && type.typeName.name !== 'ReadonlyMap')) return ValueKind.UNKNOWN;
        return type.typeArguments?.params.length === 2 ? kindOfType(type.typeArguments.params[1], this.#index.enums) : ValueKind.UNKNOWN;
    }

    /** The element type of an array type (`T[]`, `readonly T[]`, `Array<T>`, `… | null`). */
    #elementType(type : Node, depth : number) : Node | null {
        if (depth > 6) return null;
        switch (type.type) {
            case 'TSArrayType': return type.elementType;
            case 'TSTypeOperator': return type.operator === 'readonly' ? this.#elementType(type.typeAnnotation, depth + 1) : null;
            case 'TSUnionType': {
                const rest = type.types.filter((each : Node) => each.type !== 'TSNullKeyword');
                return rest.length === 1 ? this.#elementType(rest[0], depth + 1) : null;
            }
            case 'TSTypeReference': {
                if (type.typeName.type !== 'Identifier') return null;
                if ((type.typeName.name === 'Array' || type.typeName.name === 'ReadonlyArray') && type.typeArguments?.params.length === 1) return type.typeArguments.params[0];
                const decl = this.#index.typeDeclOf(this.#file, type.typeName.name);
                return decl !== null && decl.kind === DeclKind.TYPE_ALIAS ? this.#elementType(decl.node.typeAnnotation, depth + 1) : null;
            }
            default: return null;
        }
    }

    /** What a type parameter of the classes being walked extends (`D` of `class DoorSpawner<D extends ChunkData>`), or null. */
    #constraintOf(name : string) : Node | null {
        for (let k = this.#classes.length - 1; k >= 0; k--) {
            const parameters = this.#classes[k].node.typeParameters?.params ?? [];
            for (const parameter of parameters) if (parameter.name.name === name) return parameter.constraint ?? null;
        }
        return null;
    }

    /** A field's written type in a class or the classes it extends, or null. */
    #fieldType(owner : Node, name : string, depth : number) : Node | null {
        const own = fieldType(owner, name);
        if (own !== null || depth > 6 || owner.superClass === null || owner.superClass.type !== 'Identifier') return own;
        const base = this.#index.typeDeclOf(this.#file, owner.superClass.name);
        return base !== null && base.kind === DeclKind.CLASS ? this.#fieldType(base.node, name, depth + 1) : null;
    }

    /** The class declaration a type names (through `| null` and aliases), or null. */
    #classOf(type : Node, depth : number) : Node | null {
        if (depth > 6) return null;
        if (type.type === 'TSUnionType') {
            const rest = type.types.filter((each : Node) => each.type !== 'TSNullKeyword');
            return rest.length === 1 ? this.#classOf(rest[0], depth + 1) : null;
        }
        if (type.type !== 'TSTypeReference' || type.typeName.type !== 'Identifier') return null;
        const constraint = this.#constraintOf(type.typeName.name);
        if (constraint !== null) return this.#classOf(constraint, depth + 1);
        const decl = this.#index.typeDeclOf(this.#file, type.typeName.name);
        if (decl === null) return null;
        if (decl.kind === DeclKind.CLASS) return decl.node;
        return decl.kind === DeclKind.TYPE_ALIAS ? this.#classOf(decl.node.typeAnnotation, depth + 1) : null;
    }

    #returnTypeHere() : Node | null {
        for (let k = this.#frames.length - 1; k >= 0; k--) {
            const frame = this.#frames[k];
            if (frame.node.type === 'PropertyDefinition' || frame.node.type === 'StaticBlock') return null;
            return frame.node.returnType?.typeAnnotation ?? null;
        }
        return null;
    }

    /**
     * Whether a literal for this type is fine (true), certain trouble (the rule), or unknown (null).
     * Arrays, `| null` and `readonly` are looked through; nested literals are judged where they stand.
     */
    #judgeLiteralType(type : Node, depth : number) : DialectRule | true | null {
        if (depth > 6) return null;
        switch (type.type) {
            case 'TSArrayType': return this.#judgeLiteralType(type.elementType, depth + 1);
            case 'TSTypeOperator': return type.operator === 'readonly' ? this.#judgeLiteralType(type.typeAnnotation, depth + 1) : null;
            case 'TSUnionType': {
                const rest = type.types.filter((each : Node) => each.type !== 'TSNullKeyword' && each.type !== 'TSUndefinedKeyword');
                return rest.length === 1 ? this.#judgeLiteralType(rest[0], depth + 1) : null;
            }
            case 'TSTypeReference': {
                if (type.typeName.type !== 'Identifier') return null;
                const name = type.typeName.name;
                if ((name === 'Array' || name === 'ReadonlyArray') && type.typeArguments?.params.length === 1) return this.#judgeLiteralType(type.typeArguments.params[0], depth + 1);
                const decl = this.#index.typeDeclOf(this.#file, name);
                if (decl === null) return null;
                switch (decl.kind) {
                    case DeclKind.INTERFACE: return DialectRule.INTERFACE_LITERAL;
                    case DeclKind.TYPE_ALIAS: return this.#judgeLiteralType(decl.node.typeAnnotation, depth + 1);
                    case DeclKind.CLASS: return this.#judgeClass(decl.node, depth);
                    default: return null;
                }
            }
            default: return null;
        }
    }

    #judgeClass(node : Node, depth : number) : DialectRule | true | null {
        if (node.body.body.some((member : Node) => member.type === 'MethodDefinition' && member.kind === 'constructor')) return DialectRule.CTOR_CLASS_LITERAL;
        if (node.superClass === null) return true;
        if (node.superClass.type !== 'Identifier' || depth > 6) return null;
        const base = this.#index.typeDeclOf(this.#file, node.superClass.name);
        return base !== null && base.kind === DeclKind.CLASS ? this.#judgeClass(base.node, depth + 1) : null;
    }

    // ---- Members and calls ----

    #member(node : Node, parent : Node, key : string) : void {
        if (node.optional) this.#add(DialectRule.OPTIONAL_CHAINING, node);
        const object = node.object;
        const property = node.property;
        if (node.computed) {
            this.#indexAccess(node);
            return;
        }
        const name = keyName(property);
        if (object.type === 'Identifier' && this.#scope.lookup(object.name) === null) {
            if (object.name === 'Math' && name === 'random') this.#add(DialectRule.BANNED_GLOBAL, node, 'Math.random');
            if (object.name === 'Array' && (name === 'from' || name === 'of')) this.#add(DialectRule.ARRAY_FIND, node);
        }
        // `this.update` handed on uncalled.
        if (object.type === 'ThisExpression' && !(parent.type === 'CallExpression' && key === 'callee')
            && !(parent.type === 'AssignmentExpression' && key === 'left') && parent.type !== 'UpdateExpression') {
            const owner = this.#classes[this.#classes.length - 1];
            if (owner !== undefined && owner.methods.has(name)) this.#add(DialectRule.METHOD_REFERENCE, node, name);
        }
    }

    #indexAccess(node : Node) : void {
        const property = node.property;
        if (node.object.type === 'ThisExpression' && !(property.type === 'Literal' && typeof property.value === 'number')) {
            this.#add(DialectRule.STRING_INDEX_ACCESS, node);
            return;
        }
        if (property.type === 'Literal' && typeof property.value === 'string') {
            this.#add(DialectRule.STRING_INDEX_ACCESS, node);
            return;
        }
        if (property.type === 'TemplateLiteral' || (property.type === 'Identifier' && this.#kindOf(property, 0) === ValueKind.STRING)) {
            this.#add(DialectRule.STRING_INDEX_ACCESS, node);
            return;
        }
        if (property.type === 'CallExpression' && isMathCall(property, ROUNDING, (name) => this.#scope.lookup(name) === null)) {
            this.#add(DialectRule.NUMBER_INDEX, node);
        }
    }

    #call(node : Node, parent : Node) : void {
        if (node.optional) this.#add(DialectRule.OPTIONAL_CHAINING, node);
        const callee = node.callee;
        if (callee.type !== 'MemberExpression' || callee.computed) return;
        const name = keyName(callee.property);
        const argc = node.arguments.length;
        const isGlobal = (id : string) => this.#scope.lookup(id) === null;
        // A class of the game's own may have a `find(id)` or a `values()`: the array's and the Map's are told by
        // their callback, or by a receiver known to be a Map or Set, or by no class declaring the name.
        const receiver = this.#kindOf(callee.object, 0);
        const isCollection = receiver === ValueKind.MAP || receiver === ValueKind.SET;
        if (MISSING_ARRAY_METHODS.has(name) && (argc === 0 || this.#isCallback(node.arguments[0]) || !this.#index.methodNames.has(name))) this.#add(DialectRule.ARRAY_FIND, node, name);
        else if (name === 'sort' && !this.#index.methodNames.has(name)) this.#add(DialectRule.SORT_DEFAULT, node);
        else if (ITERATOR_METHODS.has(name) && argc === 0 && !isAscOnly(parent) && (isCollection || !this.#index.methodNames.has(name))) this.#add(DialectRule.MAP_ITERATOR, node, name);
        else if (name === 'forEach') {
            if (isCollection) this.#add(DialectRule.MAP_ITERATOR, node, 'forEach');
        } else if (MISSING_NUMBER_METHODS.has(name)) this.#add(DialectRule.MISSING_METHOD, node, name);
        else if (TWO_ARGUMENT_MATH.has(name) && callee.object.type === 'Identifier' && callee.object.name === 'Math' && isGlobal('Math') && argc !== 2) {
            this.#add(DialectRule.MATH_ARITY, node, `Math.${name} of ${argc}`);
        } else if (name === 'toString' && argc === 0) this.#checkPrinted(callee.object);
        else if (name === 'join' && this.#elementKind(callee.object) === ValueKind.NUMBER) this.#add(DialectRule.NUMBER_TO_STRING, node, `${this.#text(callee.object)}.join`);
        else if (name === 'get' && argc === 1) this.#mapGet(node, parent);
    }

    /** Whether an argument is a function: written in place, or a name bound to one. */
    #isCallback(node : Node | undefined) : boolean {
        if (node === undefined) return false;
        if (node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression') return true;
        if (node.type !== 'Identifier') return false;
        const binding = this.#scope.lookup(node.name);
        if (binding === null) return false;
        return binding.kind === BindingKind.FUNCTION || (binding.init !== null && (binding.init.type === 'ArrowFunctionExpression' || binding.init.type === 'FunctionExpression'))
            || (binding.kind === BindingKind.IMPORT && this.#index.declOf(this.#file, binding.name)?.kind === DeclKind.FUNCTION);
    }

    /**
     * `m.get(k)` on a Map with no `m.has(k)` before it in the same function. One asserted present (`m.get(k)!`,
     * `m.get(k) as V`) is not a guess: the code says the key is there, and if it lied TypeScript would go on with
     * `undefined` where asc traps.
     */
    #mapGet(node : Node, parent : Node) : void {
        if (parent.type === 'TSNonNullExpression' || parent.type === 'TSAsExpression') return;
        const receiver = node.callee.object;
        if (this.#kindOf(receiver, 0) !== ValueKind.MAP) return;
        const frame = this.#frames[this.#frames.length - 1];
        const from = frame === undefined ? 0 : frame.node.start;
        const before = this.#source.slice(from, node.start);
        const guard = `${this.#text(receiver)}.has(${this.#text(node.arguments[0])})`;
        if (!before.includes(guard)) this.#add(DialectRule.MAP_GET_UNGUARDED, node);
    }

    // ---- Operators ----

    #assignment(node : Node) : void {
        const op = node.operator;
        if (op === '??=') this.#add(DialectRule.NULLISH, node);
        else if (op === '||=' || op === '&&=') this.#add(DialectRule.LOGICAL_ASSIGN, node);
        else if (op === '/=') this.#division(node, node.left, node.right);
        if (op === '*=' || op === '/=' || op === '**=') this.#intLetGrows(node.left);
        else if (op === '=' || op === '+=' || op === '-=') {
            const kind = this.#kindOf(node.right, 0);
            if (kind !== ValueKind.INT && kind !== ValueKind.INT_LITERAL) this.#intLetGrows(node.left);
        }
    }

    #binary(node : Node) : void {
        const op = node.operator;
        if (op === 'in') this.#add(DialectRule.IN_DELETE, node);
        else if (op === '/') this.#division(node, node.left, node.right);
        else if (op === '+') this.#concatenation(node);
        else if (BITWISE.has(op)) {
            if (isNumberLiteral(node.left) && !isNumberLiteral(node.right) && !this.#isIntContext(this.#ancestors.length - 1)) this.#add(DialectRule.BITWISE_LITERAL_FIRST, node);
            if (op === '>>>' && node.right.type === 'Literal' && node.right.value === 0) this.#add(DialectRule.SHIFT_TO_UNSIGNED, node);
        }
    }

    /**
     * Whether the expression at `ancestors[at]` lands in an i32 for certain, where a literal first in
     * a bitwise expression is fine (checked with asc): an untyped or `i32` variable, an index, `i32(…)`,
     * or a bitwise operand of one of those.
     */
    #isIntContext(at : number) : boolean {
        for (let k = at; k >= 1; k--) {
            const parent = this.#ancestors[k - 1];
            const key = this.#keys[k];
            if (parent.type === 'BinaryExpression' && BITWISE.has(parent.operator)) continue;
            if (parent.type === 'VariableDeclarator') {
                const type = parent.id.typeAnnotation?.typeAnnotation ?? null;
                return key === 'init' && (type === null || kindOfType(type, this.#index.enums) === ValueKind.INT);
            }
            if (parent.type === 'AssignmentExpression') return key === 'right' && this.#kindOf(parent.left, 0) === ValueKind.INT;
            if (parent.type === 'MemberExpression') return key === 'property' && parent.computed;
            if (parent.type === 'CallExpression') return parent.callee.type === 'Identifier' && (parent.callee.name === 'i32' || parent.callee.name === 'u32');
            return false;
        }
        return false;
    }

    #division(node : Node, left : Node, right : Node) : void {
        // `i32(a / b)` is how the dialect asks for a whole-number division.
        const parent = this.#ancestors[this.#ancestors.length - 2];
        if (parent.type === 'CallExpression' && parent.callee.type === 'Identifier' && (parent.callee.name === 'i32' || parent.callee.name === 'u32')) return;
        const a = this.#kindOf(left, 0);
        const b = this.#kindOf(right, 0);
        if (!((a === ValueKind.INT && (b === ValueKind.INT || b === ValueKind.INT_LITERAL)) || (a === ValueKind.INT_LITERAL && b === ValueKind.INT))) return;
        // Two constants that divide exactly (`TILE_SIZE / 2`) give the same either way.
        const x = this.#constant(left);
        const y = this.#constant(right);
        if (x !== null && y !== null && y !== 0 && x % y === 0) return;
        this.#add(DialectRule.INT_DIVISION, node);
    }

    /** A whole number known as the scanner reads: a literal, or a `const` (here or imported) initialised with one. */
    #constant(node : Node) : number | null {
        if (node.type === 'Literal') return typeof node.value === 'number' && Number.isInteger(node.value) ? node.value : null;
        if (node.type === 'UnaryExpression' && node.operator === '-') {
            const inner = this.#constant(node.argument);
            return inner === null ? null : -inner;
        }
        if (node.type !== 'Identifier') return null;
        const binding = this.#scope.lookup(node.name);
        if (binding === null) return null;
        let init : Node | null = null;
        if (binding.kind === BindingKind.CONST) init = binding.init;
        else if (binding.kind === BindingKind.IMPORT) {
            const decl = this.#index.declOf(this.#file, node.name);
            if (decl !== null && decl.declarator !== null && decl.node.kind === 'const') init = decl.declarator.init;
        }
        return init === null || init.type === 'Identifier' ? null : this.#constant(init);
    }

    /** `'text' + x`, where x may not be a string. Each `+` of a chain judges its own right side (and the first its left). */
    #concatenation(node : Node) : void {
        const left = this.#kindOf(node.left, 0);
        const right = this.#kindOf(node.right, 0);
        if (left !== ValueKind.STRING && right !== ValueKind.STRING) return;
        const other = left === ValueKind.STRING ? node.right : node.left;
        const kind = left === ValueKind.STRING ? right : left;
        if (kind !== ValueKind.STRING) this.#add(DialectRule.STRING_CONCAT, other, this.#text(other));
    }

    /** A value printed by a template literal or `toString()`: an f64 prints differently under asc. */
    #checkPrinted(expression : Node) : void {
        const kind = this.#kindOf(expression, 0);
        if (kind === ValueKind.STRING || kind === ValueKind.INT || kind === ValueKind.INT_LITERAL || kind === ValueKind.BOOL) return;
        this.#add(DialectRule.NUMBER_TO_STRING, expression, this.#text(expression));
    }

    /** A `let n = 0` with no type, outside a `for` header: watched, in case it is later given a fraction or multiplied. */
    #declarator(node : Node, parent : Node) : void {
        if (node.id.type === 'Identifier' && !node.id.typeAnnotation && node.init !== null && isWholeNumberExpression(node.init)
            && this.#scope.names.get(node.id.name)?.forCounter !== true) this.#add(DialectRule.UNTYPED_WHOLE_NUMBER, node, node.id.name);
        if (parent.kind !== 'let' || node.id.type !== 'Identifier' || node.id.typeAnnotation || kindOfLiteral(node.init) !== ValueKind.INT_LITERAL) return;
        const binding = this.#scope.names.get(node.id.name);
        if (binding !== undefined && !binding.forCounter) this.#intLets.set(binding, node);
    }

    /** A watched `let` read as a quantity: asc made it an i32, and it won't stay whole. */
    #intLetGrows(target : Node) : void {
        if (target.type !== 'Identifier') return;
        const binding = this.#scope.lookup(target.name);
        const declarator = binding === null ? undefined : this.#intLets.get(binding);
        if (declarator !== undefined) this.#addOnce(DialectRule.UNANNOTATED_INT_LET, declarator, `${declarator.start}`, target.name);
    }

    // ---- Types ----

    #union(node : Node) : void {
        const rest = node.types.filter((each : Node) => each.type !== 'TSNullKeyword');
        if (rest.length !== 1 || rest.length === node.types.length) {
            this.#add(DialectRule.UNION_TYPE, node);
            return;
        }
        // `X | null`: only a reference can be null.
        const kind = kindOfType(rest[0], this.#index.enums);
        if (kind === ValueKind.NUMBER || kind === ValueKind.INT || kind === ValueKind.BOOL) this.#add(DialectRule.UNION_TYPE, node, 'a value type cannot be null');
    }

    /** What an exported alias stands for: a plain rename, a function type, or a structure of its own. */
    #aliasKind(type : Node) : string {
        if (type.type === 'TSTypeReference' && !type.typeArguments && type.typeName.type === 'Identifier') {
            const decl = this.#index.declOf(this.#file, type.typeName.name);
            if (decl !== null && (decl.kind === DeclKind.CLASS || decl.kind === DeclKind.ENUM || decl.kind === DeclKind.INTERFACE)) return 'rename';
            return 'rename of another alias or a library type';
        }
        if (type.type === 'TSFunctionType') return 'function type';
        if (type.type === 'TSUnionType') return 'union';
        if (type.type === 'TSTypeLiteral') return 'object type';
        return 'other structural type';
    }

    // ---- Narrowing ----

    #ifStatement(node : Node, parent : Node, key : string) : boolean {
        const ascBranch = ascTargetTest(node.test);
        if (ascBranch === AscBranch.THEN_IS_JAVASCRIPT) {
            // The consequent runs only as JavaScript: asc never compiles it.
            this.#visit(node.test, node, 'test');
            if (node.alternate !== null) this.#visit(node.alternate, node, 'alternate');
            return false;
        }
        if (ascBranch === AscBranch.ELSE_IS_JAVASCRIPT) {
            this.#visit(node.test, node, 'test');
            this.#visit(node.consequent, node, 'consequent');
            return false;
        }
        this.#narrowingIn(node.test, [node.consequent], node);
        // `if (this.x === null) return;` narrows the rest of the block.
        if (exits(node.consequent) && (parent.type === 'BlockStatement' || parent.type === 'Program' || parent.type === 'SwitchCase') && Array.isArray(parent[key])) {
            const siblings : Node[] = parent[key];
            const after = siblings.slice(siblings.indexOf(node) + 1);
            this.#narrowedFields(node.test, false, after, node);
        }
        return true;
    }

    /** Checks the uses a test narrows: nullable fields checked on themselves, and `instanceof` without a cast. */
    #narrowingIn(test : Node, scope : readonly Node[], site : Node) : void {
        this.#narrowedFields(test, true, scope, site);
        for (const value of instanceofTested(test)) {
            const name = value.name;
            let used : Node | null = null;
            for (const each of scope) {
                walk(each, (inner) => {
                    if (used === null && inner.type === 'MemberExpression' && inner.object.type === 'Identifier' && inner.object.name === name) used = inner;
                });
            }
            if (used !== null) this.#addOnce(DialectRule.INSTANCEOF_NARROWING, used, `${site.start}:${name}`, name);
        }
    }

    #narrowedFields(test : Node, whenTrue : boolean, scope : readonly Node[], site : Node) : void {
        for (const path of nonNullPaths(test, whenTrue)) {
            const text = this.#text(path);
            let used : Node | null = null;
            for (const each of scope) {
                walk(each, (inner) => {
                    if (used === null && inner.type === 'MemberExpression' && inner.object.type === 'MemberExpression' && this.#text(inner.object) === text) used = inner;
                });
            }
            if (used !== null) this.#addOnce(DialectRule.FIELD_NARROWING, used, `${site.start}:${text}`, text);
        }
    }

    // ---- What a value is ----

    #kindOf(node : Node, depth : number) : ValueKind {
        if (depth > 10) return ValueKind.UNKNOWN;
        switch (node.type) {
            case 'Literal': return kindOfLiteral(node);
            case 'TemplateLiteral': return ValueKind.STRING;
            case 'Identifier': {
                if (node.name === 'Infinity' || node.name === 'NaN') return ValueKind.NUMBER;
                const binding = this.#scope.lookup(node.name);
                return binding === null ? ValueKind.UNKNOWN : this.#kindOfBinding(binding, depth);
            }
            case 'MemberExpression': {
                // `xs[i]` of an array whose type can be seen.
                if (node.computed) return this.#elementKind(node.object);
                const name = keyName(node.property);
                if (INT_NAMES.has(name)) return ValueKind.INT;
                if (node.object.type === 'Identifier') {
                    const binding = this.#scope.lookup(node.object.name);
                    if (binding !== null && (binding.kind === BindingKind.ENUM || (binding.kind === BindingKind.IMPORT && this.#index.declOf(this.#file, node.object.name)?.kind === DeclKind.ENUM))) return ValueKind.INT;
                    if (binding === null && node.object.name === 'Math') return ValueKind.NUMBER;
                }
                // `chunk.key`: the field's type, where the object's type can be seen; else what every member of that name agrees on.
                const type = this.#typeOfTarget(node);
                const kind = type === null ? ValueKind.UNKNOWN : kindOfType(type, this.#index.enums);
                return kind === ValueKind.UNKNOWN || kind === ValueKind.OTHER ? this.#index.memberKind(name) : kind;
            }
            case 'CallExpression': {
                const callee = node.callee;
                if (callee.type === 'Identifier') {
                    if (callee.name === 'i32' || callee.name === 'u32') return ValueKind.INT;
                    if (callee.name === 'f64') return ValueKind.NUMBER;
                    if (callee.name === 'bool') return ValueKind.BOOL;
                    const decl = this.#index.declOf(this.#file, callee.name);
                    if (decl !== null && decl.kind === DeclKind.FUNCTION) return kindOfType(decl.node.returnType?.typeAnnotation ?? null, this.#index.enums);
                    return this.#index.returnKind(callee.name);
                }
                if (callee.type === 'MemberExpression' && !callee.computed) {
                    const name = keyName(callee.property);
                    if (callee.object.type === 'Identifier' && callee.object.name === 'Math' && this.#scope.lookup('Math') === null) return ValueKind.NUMBER;
                    if (INT_METHODS.has(name)) return ValueKind.INT;
                    if (STRING_METHODS.has(name)) return ValueKind.STRING;
                    // `slice` and `concat` of a string give a string (of an array, an array).
                    if ((name === 'slice' || name === 'concat') && this.#kindOf(callee.object, depth + 1) === ValueKind.STRING) return ValueKind.STRING;
                    // `reduce<i32>(…)`, `map<string>(…)`: the type argument says.
                    if ((name === 'reduce' || name === 'reduceRight') && node.typeArguments?.params.length === 1) return kindOfType(node.typeArguments.params[0], this.#index.enums);
                    if (name === 'get' && node.arguments.length === 1) {
                        const value = this.#mapValueKind(callee.object);
                        if (value !== ValueKind.UNKNOWN) return value;
                    }
                    if ((name === 'pop' || name === 'shift') && node.arguments.length === 0) return this.#elementKind(callee.object);
                    return this.#index.returnKind(name);
                }
                return ValueKind.UNKNOWN;
            }
            case 'BinaryExpression': {
                const op = node.operator;
                if (BITWISE.has(op)) return ValueKind.INT;
                if (op === '===' || op === '!==' || op === '==' || op === '!=' || op === '<' || op === '>' || op === '<=' || op === '>=' || op === 'instanceof' || op === 'in') return ValueKind.BOOL;
                const a = this.#kindOf(node.left, depth + 1);
                const b = this.#kindOf(node.right, depth + 1);
                if (op === '+' && (a === ValueKind.STRING || b === ValueKind.STRING)) return ValueKind.STRING;
                const whole = (k : ValueKind) => k === ValueKind.INT || k === ValueKind.INT_LITERAL;
                if (whole(a) && whole(b) && op !== '**') return a === ValueKind.INT_LITERAL && b === ValueKind.INT_LITERAL ? ValueKind.INT_LITERAL : ValueKind.INT;
                return ValueKind.NUMBER;
            }
            case 'UnaryExpression':
                if (node.operator === '!' || node.operator === 'delete') return ValueKind.BOOL;
                if (node.operator === 'typeof') return ValueKind.STRING;
                if (node.operator === '-' || node.operator === '~') return this.#kindOf(node.argument, depth + 1);
                return ValueKind.NUMBER;
            case 'ConditionalExpression': case 'LogicalExpression': {
                const a = this.#kindOf(node.type === 'ConditionalExpression' ? node.consequent : node.left, depth + 1);
                const b = this.#kindOf(node.type === 'ConditionalExpression' ? node.alternate : node.right, depth + 1);
                if (a === b) return a;
                const whole = (k : ValueKind) => k === ValueKind.INT || k === ValueKind.INT_LITERAL;
                return whole(a) && whole(b) ? ValueKind.INT : ValueKind.UNKNOWN;
            }
            case 'TSAsExpression': case 'TSTypeAssertion': {
                const kind = kindOfType(node.typeAnnotation, this.#index.enums);
                return kind === ValueKind.OTHER || kind === ValueKind.UNKNOWN ? this.#kindOf(node.expression, depth + 1) : kind;
            }
            case 'TSNonNullExpression': return this.#kindOf(node.expression, depth + 1);
            case 'AssignmentExpression': return this.#kindOf(node.right, depth + 1);
            case 'UpdateExpression': return this.#kindOf(node.argument, depth + 1);
            case 'NewExpression': return kindOfLiteral(node);
            case 'ArrayExpression': case 'ObjectExpression': case 'ArrowFunctionExpression': case 'FunctionExpression': return ValueKind.OTHER;
            default: return ValueKind.UNKNOWN;
        }
    }

    #kindOfBinding(binding : Binding, depth : number) : ValueKind {
        if (binding.type !== null) return kindOfType(binding.type, this.#index.enums);
        switch (binding.kind) {
            case BindingKind.LET: case BindingKind.CONST: case BindingKind.VAR: case BindingKind.PARAM: {
                if (binding.init === null) return ValueKind.UNKNOWN;
                const literal = kindOfLiteral(binding.init);
                if (literal === ValueKind.INT_LITERAL) return ValueKind.INT;
                if (literal !== ValueKind.UNKNOWN) return literal;
                return this.#kindOf(binding.init, depth + 1);
            }
            case BindingKind.IMPORT: {
                const decl = this.#index.declOf(this.#file, binding.name);
                if (decl === null || decl.declarator === null) return ValueKind.UNKNOWN;
                const type = decl.declarator.id.typeAnnotation?.typeAnnotation ?? null;
                if (type !== null) return kindOfType(type, this.#index.enums);
                const literal = kindOfLiteral(decl.declarator.init);
                return literal === ValueKind.INT_LITERAL ? ValueKind.INT : literal;
            }
            default: return ValueKind.OTHER;
        }
    }
}

// ---------------------------------------------------------------------------------------------------
// Small helpers.

/** Whole-number literals alone, joined by arithmetic or bitwise operators: what asc types as an i32 with no annotation. */
function isWholeNumberExpression(node : Node) : boolean {
    switch (node.type) {
        case 'Literal': return typeof node.value === 'number' && (/^0[xob]/i.test(node.raw) || !/[.eE]/.test(node.raw));
        case 'ParenthesizedExpression': return isWholeNumberExpression(node.expression);
        case 'UnaryExpression': return (node.operator === '-' || node.operator === '+' || node.operator === '~') && isWholeNumberExpression(node.argument);
        case 'BinaryExpression': return WHOLE_NUMBER_OPERATORS.has(node.operator) && isWholeNumberExpression(node.left) && isWholeNumberExpression(node.right);
        default: return false;
    }
}
const WHOLE_NUMBER_OPERATORS : ReadonlySet<string> = new Set(['+', '-', '*', '/', '%', '<<', '>>', '>>>', '&', '|', '^']);

function isNumberLiteral(node : Node) : boolean {
    if (node.type === 'Literal') return typeof node.value === 'number';
    return node.type === 'UnaryExpression' && (node.operator === '-' || node.operator === '~') && isNumberLiteral(node.argument);
}

function isMathCall(node : Node, names : ReadonlySet<string>, isGlobal : (name : string) => boolean) : boolean {
    const callee = node.callee;
    return callee.type === 'MemberExpression' && !callee.computed && callee.object.type === 'Identifier' && callee.object.name === 'Math'
        && isGlobal('Math') && names.has(nameOf(callee.property));
}

/** `changetype<T>(map.keys())`: the asc spelling of a portable helper, written for asc alone. */
function isAscOnly(parent : Node) : boolean {
    return parent.type === 'CallExpression' && parent.callee.type === 'Identifier' && parent.callee.name === 'changetype';
}

const AscBranch = { NONE: 0, THEN_IS_JAVASCRIPT: 1, ELSE_IS_JAVASCRIPT: 2 } as const;
type AscBranch = (typeof AscBranch)[keyof typeof AscBranch];

/** `if (ASC_TARGET == 0)`: the branch asc never compiles. */
function ascTargetTest(test : Node) : AscBranch {
    if (test.type !== 'BinaryExpression') return AscBranch.NONE;
    const isTarget = (n : Node) => n.type === 'Identifier' && n.name === 'ASC_TARGET';
    const isZero = (n : Node) => n.type === 'Literal' && n.value === 0;
    if (!((isTarget(test.left) && isZero(test.right)) || (isZero(test.left) && isTarget(test.right)))) return AscBranch.NONE;
    if (test.operator === '==' || test.operator === '===') return AscBranch.THEN_IS_JAVASCRIPT;
    if (test.operator === '!=' || test.operator === '!==') return AscBranch.ELSE_IS_JAVASCRIPT;
    return AscBranch.NONE;
}

/** Whether a statement always leaves (`return`, `throw`, `continue`, `break`, or a block ending in one). */
function exits(statement : Node) : boolean {
    if (statement.type === 'ReturnStatement' || statement.type === 'ThrowStatement' || statement.type === 'ContinueStatement' || statement.type === 'BreakStatement') return true;
    return statement.type === 'BlockStatement' && statement.body.length > 0 && exits(statement.body[statement.body.length - 1]);
}

/** A member path a scanner can compare by its text: `this.x`, `this.#x`, `a.b.c`. */
function isMemberPath(node : Node) : boolean {
    if (node.type !== 'MemberExpression' || node.computed || node.optional) return false;
    const object = node.object;
    return object.type === 'ThisExpression' || object.type === 'Identifier' || isMemberPath(object);
}

/** The member paths a test proves non-null when it is `whenTrue`: `this.x !== null && …`, or `this.x === null` when false. */
function nonNullPaths(test : Node, whenTrue : boolean) : Node[] {
    if (test.type === 'LogicalExpression') {
        if ((test.operator === '&&' && whenTrue) || (test.operator === '||' && !whenTrue)) return [...nonNullPaths(test.left, whenTrue), ...nonNullPaths(test.right, whenTrue)];
        return [];
    }
    if (test.type === 'UnaryExpression' && test.operator === '!') return nonNullPaths(test.argument, !whenTrue);
    if (test.type === 'BinaryExpression') {
        const isNothing = (n : Node) => (n.type === 'Literal' && n.value === null && n.raw === 'null') || (n.type === 'Identifier' && n.name === 'undefined');
        const proves = ((test.operator === '!==' || test.operator === '!=') && whenTrue) || ((test.operator === '===' || test.operator === '==') && !whenTrue);
        if (!proves) return [];
        if (isNothing(test.right) && isMemberPath(test.left)) return [test.left];
        if (isNothing(test.left) && isMemberPath(test.right)) return [test.right];
        return [];
    }
    return whenTrue && isMemberPath(test) ? [test] : [];
}

/** The plain names a test checks with `instanceof` (`a instanceof Cat && …`). */
function instanceofTested(test : Node) : Node[] {
    if (test.type === 'LogicalExpression' && test.operator === '&&') return [...instanceofTested(test.left), ...instanceofTested(test.right)];
    if (test.type === 'BinaryExpression' && test.operator === 'instanceof' && test.left.type === 'Identifier') return [test.left];
    return [];
}

/** A field of a class, by name. */
function fieldNode(classNode : Node, name : string) : Node | null {
    for (const member of classNode.body.body) {
        if (member.type === 'PropertyDefinition' && keyName(member.key) === name) return member;
    }
    return null;
}

/** Whether a loop's body indexes with a name itself (`xs[i]`): a counter that is only a quantity, or is handed on, is not an index. */
function readsAsIndex(body : Node, name : string) : boolean {
    let found = false;
    walk(body, (node : Node) => {
        if (node.type === 'MemberExpression' && node.computed && node.property.type === 'Identifier' && node.property.name === name) found = true;
    });
    return found;
}

/** A method of a class, by name (not its constructor or accessors), or null. */
function methodNode(classNode : Node, name : string) : Node | null {
    for (const member of classNode.body.body) {
        if (member.type === 'MethodDefinition' && member.kind === 'method' && keyName(member.key) === name) return member;
    }
    return null;
}

/** The written type of a function's parameter at an index, or null. */
function parameterType(fn : Node, index : number) : Node | null {
    if (index < 0 || index >= fn.params.length) return null;
    let parameter : Node = fn.params[index];
    if (parameter.type === 'TSParameterProperty') parameter = parameter.parameter;
    if (parameter.type === 'AssignmentPattern') parameter = parameter.left;
    return parameter.typeAnnotation?.typeAnnotation ?? null;
}

/** A field's written type in a class. */
function fieldType(classNode : Node, name : string) : Node | null {
    return fieldNode(classNode, name)?.typeAnnotation?.typeAnnotation ?? null;
}

/**
 * The constructor's first use of `this` before every field asc needs set is set: a field of a
 * reference type that can't be null, with no initialiser and no `!`. (A number, a boolean or an enum
 * starts at zero, and `X | null` at null; writing any field first is fine. Checked with asc.)
 */
function thisBeforeFieldsSet(classNode : Node, enums : ReadonlySet<string>) : Node | null {
    const unset = new Set<string>();
    let constructor : Node | null = null;
    for (const member of classNode.body.body) {
        if (member.type === 'PropertyDefinition' && !member.static && member.value === null && !member.definite && !member.declare && !member.optional) {
            const name = keyName(member.key);
            const type = member.typeAnnotation?.typeAnnotation ?? null;
            const startsEmpty = type !== null && (type.type === 'TSUnionType' || ([ValueKind.NUMBER, ValueKind.INT, ValueKind.BOOL] as readonly ValueKind[]).includes(kindOfType(type, enums)));
            if (name !== '' && !startsEmpty) unset.add(name);
        }
        if (member.type === 'MethodDefinition' && member.kind === 'constructor') constructor = member.value;
    }
    if (constructor === null || unset.size === 0 || constructor.body === null) return null;
    // When each field is set (the end of its first assignment), and every `this` read in between.
    const setAt = new Map<string, number>();
    const assignedThis = new Set<Node>();
    walk(constructor.body, (node) => {
        if (node.type === 'AssignmentExpression' && node.operator === '=' && node.left.type === 'MemberExpression' && node.left.object.type === 'ThisExpression' && !node.left.computed) {
            const name = keyName(node.left.property);
            assignedThis.add(node.left.object);
            if (unset.has(name) && !setAt.has(name)) setAt.set(name, node.end);
        }
    });
    let first : Node | null = null;
    walk(constructor.body, (node) => {
        if (first !== null || node.type !== 'ThisExpression' || assignedThis.has(node)) return;
        for (const name of unset) {
            const at = setAt.get(name);
            if (at === undefined || at > node.start) {
                first = node;
                return;
            }
        }
    });
    return first;
}

// ---------------------------------------------------------------------------------------------------

/** What every dialect file tells the scan of one: the top-level names, enums, members and returns across them all. */
export type DialectFacts = DialectIndex;

/** Parses every dialect file once and learns what each declares (the scan of any one file needs them all). */
export function learnDialect(sources : ReadonlyMap<string, string>, parse : ParseTypeScript) : DialectFacts {
    return new DialectIndex(parseAll(sources, parse));
}

/** Every construct outside the dialect in one file (its path, its text and its parsed text), in line order. */
export function scanDialectFile(file : string, source : string, ast : object, facts : DialectFacts) : DialectFinding[] {
    const found = new FileScan(file, source, facts).run(ast as Node);
    walk(ast as Node, (node) => {
        if (node.type !== 'ClassDeclaration' && node.type !== 'ClassExpression') return;
        const at = thisBeforeFieldsSet(node, facts.enums);
        if (at !== null) found.push(finding(file, source, at, DialectRule.THIS_BEFORE_FIELDS_SET));
    });
    found.sort((a, b) => a.line - b.line);
    return found;
}

function parseAll(sources : ReadonlyMap<string, string>, parse : ParseTypeScript) : Map<string, Node> {
    const asts = new Map<string, Node>();
    for (const [file, source] of [...sources].sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)) {
        asts.set(file, parse(source, { lang: 'ts', preserveParens: false }, file) as Node);
    }
    return asts;
}

/**
 * Every construct outside the dialect in the given files (paths in the tree, or any paths for
 * fixtures), in path and line order. Each file is parsed once; nothing is cached between calls.
 */
export function scanDialect(sources : ReadonlyMap<string, string>, parse : ParseTypeScript) : DialectFinding[] {
    const asts = parseAll(sources, parse);
    const index = new DialectIndex(asts);
    const findings : DialectFinding[] = [];
    for (const [file, ast] of asts) findings.push(...scanDialectFile(file, sources.get(file)!, ast, index));
    return findings;
}

function finding(file : string, source : string, node : Node, rule : DialectRule) : DialectFinding {
    const line = source.slice(0, node.start).split('\n').length;
    const text = source.split('\n')[line - 1].trim();
    return { file, line, rule, text: text.length > 200 ? `${text.slice(0, 197)}...` : text, detail: '' };
}
