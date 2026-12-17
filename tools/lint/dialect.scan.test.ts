import { describe, expect, it } from 'vitest';
import { parseAst } from 'vitest/node';
import { Certainty, DIALECT_RULES, DialectRule, ruleInfo, scanDialect, type DialectFinding } from './dialect.scan.ts';

/**
 * The dialect scanner (`dialect.scan.ts`), grounded in the real compilers: every construct asc or tsc refuses
 * in `fixtures/fails/` is flagged with the rule its file is named for, and the dialect code that compiles and
 * runs alike on both (`fixtures/ok/`) is clean but for what the dialect bans though asc compiles it
 * (`node tools/lint/compileFixtures.mjs` checks each file against both compilers). Then small inline fixtures
 * pin the scope analysis and the other rules.
 */

const FIXTURES_ROOT = './fixtures/';
const FIXTURES = new Map(
    Object.entries(import.meta.glob<string>(
        ['./fixtures/**/*.ts'],
        { query: '?raw', import: 'default', eager: true },
    )).map(([path, source]) => [path.slice(FIXTURES_ROOT.length), source]),
);

/** Each file of fixtures/fails, by name, and the rule that flags what asc refuses in it. */
const FAILS : ReadonlyMap<string, DialectRule> = new Map([
    ['anyType', DialectRule.ANY_UNKNOWN],
    ['arrayHoles', DialectRule.ARRAY_FIND],
    ['arrowFieldCapturingThis', DialectRule.CAPTURING_CLOSURE],
    ['asConst', DialectRule.RECORD_MAPPED],
    ['capturingClosure', DialectRule.CAPTURING_CLOSURE],
    ['capturingThis', DialectRule.CAPTURING_CLOSURE],
    ['classAsValue', DialectRule.CLASS_AS_VALUE],
    ['contextualKeywordNames', DialectRule.IDENTIFIER_OF],
    ['destructuring', DialectRule.DESTRUCTURING],
    ['destructuringArray', DialectRule.DESTRUCTURING],
    ['exportType', DialectRule.IMPORT_TYPE],
    ['fieldNarrowing', DialectRule.FIELD_NARROWING],
    ['forOf', DialectRule.FOR_OF],
    ['hashPrivate', DialectRule.HASH_PRIVATE],
    ['i64Type', DialectRule.BANNED_TYPE],
    ['importInlineType', DialectRule.IMPORT_TYPE],
    ['importType', DialectRule.IMPORT_TYPE],
    ['indexSignature', DialectRule.RECORD_MAPPED],
    ['instanceofNarrowing', DialectRule.INSTANCEOF_NARROWING],
    ['jsonParse', DialectRule.BANNED_GLOBAL],
    ['labelledBreak', DialectRule.LABELLED],
    ['mapKeysAsArray', DialectRule.MAP_ITERATOR],
    ['mappedTypes', DialectRule.RECORD_MAPPED],
    ['nestedFunction', DialectRule.CAPTURING_CLOSURE],
    ['nullishCoalescing', DialectRule.NULLISH],
    ['numberIndex', DialectRule.NUMBER_INDEX],
    ['objectKeys', DialectRule.BANNED_GLOBAL],
    ['objectLiteralCtorClass', DialectRule.CTOR_CLASS_LITERAL],
    ['objectLiteralForInterface', DialectRule.INTERFACE_LITERAL],
    ['optionalChaining', DialectRule.OPTIONAL_CHAINING],
    ['optionalReferenceParameter', DialectRule.OPTIONAL_MEMBER],
    ['optionalValueParameter', DialectRule.OPTIONAL_MEMBER],
    ['recordType', DialectRule.RECORD_MAPPED],
    ['satisfies', DialectRule.RECORD_MAPPED],
    ['spreadArray', DialectRule.SPREAD_REST],
    ['spreadObject', DialectRule.SPREAD_REST],
    ['staticArray', DialectRule.BANNED_TYPE],
    ['stringCall', DialectRule.BANNED_GLOBAL],
    ['stringEnum', DialectRule.STRING_ENUM],
    ['stringIndexAccess', DialectRule.STRING_INDEX_ACCESS],
    ['symbolIterator', DialectRule.SYMBOL_ITERATOR],
    ['thisBeforeFieldsSet', DialectRule.THIS_BEFORE_FIELDS_SET],
    ['tryCatch', DialectRule.TRY_CATCH],
    ['tuples', DialectRule.TUPLE],
    ['undefinedValue', DialectRule.UNDEFINED],
    ['unionTypes', DialectRule.UNION_TYPE],
    ['unknownType', DialectRule.ANY_UNKNOWN],
]);

/** The fixtures/fails files no scanner can flag, and why. */
const OUT_OF_REACH : ReadonlyMap<string, string> = new Map([
    ['abstractInstantiation', 'tsc refuses `new` of an abstract class (TS2511) as asc does: a type error both compilers report, not a construct of its own.'],
    ['importTypeAliasPlain', 'a plain `import { Alias }` is the dialect\'s own spelling; tsc refuses it only under verbatimModuleSyntax (TS1484), which the dialect\'s tsconfig turns off.'],
]);

interface Expected {
    readonly file : string;
    readonly rule : DialectRule;
    readonly count : number;
    readonly why : string;
}

/** Hard findings in fixtures/ok: constructs asc compiles that the dialect bans all the same. Nothing else may be found there. */
const BANNED_THOUGH_COMPILED : readonly Expected[] = [
    { file: 'ok/constCapture.ts', rule: DialectRule.CAPTURING_CLOSURE, count: 1, why: 'asc inlines a local `const` with a constant initialiser, so this closure compiles; the dialect bans it anyway, since a scanner can\'t tell it from one that captures.' },
    { file: 'ok/numberConversions.ts', rule: DialectRule.CAST_TO_INT, count: 2, why: '`<i32>x` and `x as i32` compile both ways but convert only under asc: the file shows them parting.' },
    { file: 'ok/numbers.ts', rule: DialectRule.CAST_TO_INT, count: 1, why: '`<i32>Math.floor(x)`: as above.' },
    { file: 'ok/parameters.ts', rule: DialectRule.OPTIONAL_MEMBER, count: 1, why: '`x? : f64` compiles while every call passes it; left out, it is 0 under asc and NaN in JavaScript.' },
    { file: 'ok/surprises.ts', rule: DialectRule.SPREAD_REST, count: 1, why: 'rest parameters compile and match, but build an array each call: the dialect keeps fixed arities.' },
    { file: 'ok/surprises.ts', rule: DialectRule.TYPEOF, count: 2, why: '`typeof` compiles on a known type, where it tells nothing.' },
    { file: 'ok/arrays.ts', rule: DialectRule.SORT_DEFAULT, count: 2, why: 'a sort with a comparator compiles both ways, and these few items with no two equal sort the same; past 48 items asc\'s sort is not stable, so the game sorts with sortStably.' },
    { file: 'ok/integerTraps.ts', rule: DialectRule.UNTYPED_WHOLE_NUMBER, count: 1, why: '`const big = 100000`: the file\'s own trap, an i32 under asc whose square wraps.' },
    { file: 'ok/moreTypes.ts', rule: DialectRule.UNTYPED_WHOLE_NUMBER, count: 2, why: 'a sum and a counter of whole numbers, i32 on both sides as they are used; the dialect writes the type all the same.' },
];

/** Heuristic findings in fixtures/ok, each explained: where the code really does what the rule warns of, or where the guess is wrong. */
const GUESSES_IN_THE_FIXTURES : readonly Expected[] = [
    { file: 'ok/arrays.ts', rule: DialectRule.NUMBER_TO_STRING, count: 7, why: 'right: `join` of f64 arrays prints `3.0` under asc.' },
    { file: 'ok/collectionsPortable.ts', rule: DialectRule.STRING_CONCAT, count: 1, why: 'wrong: `keysOf(map)` gives the Map\'s key type, which the scanner can\'t follow through a generic.' },
    { file: 'ok/collectionsPortable.ts', rule: DialectRule.NUMBER_TO_STRING, count: 2, why: 'wrong: `valuesOf(map)` gives i32s here, through a generic the scanner can\'t follow.' },
    { file: 'ok/generics.ts', rule: DialectRule.STRING_CONCAT, count: 1, why: 'wrong: `new Box<string>(…).value` is a string, through a generic.' },
    { file: 'ok/generics.ts', rule: DialectRule.NUMBER_TO_STRING, count: 1, why: 'right: `Box<f64>`\'s value printed.' },
    { file: 'ok/integerTraps.ts', rule: DialectRule.INT_DIVISION, count: 2, why: 'right: `i / ITEMS.length` and `odd.length / 2`, the file\'s own traps.' },
    { file: 'ok/numbers.ts', rule: DialectRule.INT_DIVISION, count: 1, why: 'right: `f64(a / b)` of two i32s, the file\'s own trap.' },
    { file: 'ok/strings.ts', rule: DialectRule.NUMBER_TO_STRING, count: 6, why: 'right: each prints an f64, the file\'s own examples of how asc prints differently.' },
];

const isDialectSample = (file : string) => file.startsWith('ok/');
const tally = (findings : readonly DialectFinding[]) => {
    const counts = new Map<string, number>();
    for (const finding of findings) counts.set(`${finding.file} ${finding.rule}`, (counts.get(`${finding.file} ${finding.rule}`) ?? 0) + 1);
    return Object.fromEntries([...counts].sort());
};
const expectedTally = (list : readonly Expected[]) => Object.fromEntries(list.map((each) => [`${each.file} ${each.rule}`, each.count] as const).sort());

describe('the dialect scanner, against the fixtures', () => {
    const found = scanDialect(FIXTURES, parseAst);
    const failNames = [...FIXTURES.keys()].filter((file) => file.startsWith('fails/')).map((file) => file.slice('fails/'.length, -'.ts'.length));

    it('reads every fixture', () => {
        expect(failNames.length).toBeGreaterThan(40);
        expect([...FIXTURES.keys()].filter(isDialectSample).length).toBeGreaterThan(25);
    });

    it('names every file of fixtures/fails, with its rule or as out of a scanner\'s reach', () => {
        expect(failNames.filter((name) => !FAILS.has(name) && !OUT_OF_REACH.has(name))).toEqual([]);
        expect([...FAILS.keys(), ...OUT_OF_REACH.keys()].filter((name) => !failNames.includes(name))).toEqual([]);
    });

    it('flags each construct asc refuses with the rule its file is named for', () => {
        const missed = [...FAILS].filter(([name, rule]) => !found.some((each) => each.file === `fails/${name}.ts` && each.rule === rule));
        expect(missed.map(([name, rule]) => `${name}: ${rule}`)).toEqual([]);
    });

    it('finds nothing hard in fixtures/ok but what the dialect bans though asc compiles it', () => {
        const hard = found.filter((each) => isDialectSample(each.file) && ruleInfo(each.rule).certainty === Certainty.HARD);
        expect(tally(hard)).toEqual(expectedTally(BANNED_THOUGH_COMPILED));
    });

    it('guesses in fixtures/ok only where each guess is explained', () => {
        const guesses = found.filter((each) => isDialectSample(each.file) && ruleInfo(each.rule).certainty === Certainty.HEURISTIC);
        expect(tally(guesses)).toEqual(expectedTally(GUESSES_IN_THE_FIXTURES));
    });
});

describe('the rules', () => {
    it('are each listed once, with what they ban and what to write instead', () => {
        const ids = DIALECT_RULES.map((info) => info.rule);
        expect(ids.filter((id, k) => ids.indexOf(id) !== k)).toEqual([]);
        expect(Object.values(DialectRule).filter((id) => !ids.includes(id))).toEqual([]);
        expect(DIALECT_RULES.filter((info) => info.bans === '' || info.instead === '')).toEqual([]);
    });
});

/** The findings of some rules in a one-file fixture, as `line rule [detail]`. */
function scan(source : string, rules : readonly DialectRule[], files : ReadonlyMap<string, string> = new Map()) : string[] {
    const sources = new Map([...files, ['fixture.ts', source]]);
    return scanDialect(sources, parseAst)
        .filter((each) => each.file === 'fixture.ts' && rules.includes(each.rule))
        .map((each) => `${each.line} ${each.rule}${each.detail === '' ? '' : ` [${each.detail}]`}`);
}

const CLOSURES = [DialectRule.CAPTURING_CLOSURE, DialectRule.CLOSURE_ARRAY_METHOD];
const closures = (...lines : string[]) => scan(lines.join('\n'), CLOSURES);
const OTHER_FILE = new Map([['other.ts', 'export const a : number = 1;\nexport const b : number = 2;\nexport function twice(x : number) : number { return x * 2; }']]);

describe('capturing closures', () => {
    it('captures a local', () => {
        expect(closures('function f() : () => number {', '    const n = Math.sqrt(2);', '    return () => n;', '}')).toEqual(['3 capturing-closure [captures n]']);
    });

    it('captures a parameter', () => {
        expect(closures('function f(by : number) : (x : number) => number {', '    return (x : number) => x * by;', '}')).toEqual(['2 capturing-closure [captures by]']);
    });

    it('captures `this` in a method', () => {
        expect(closures('class A {', '    n : number = 1;', '    make() : () => number { return () => this.n; }', '}')).toEqual(['3 capturing-closure [captures this]']);
    });

    it('captures `super` and `arguments`', () => {
        expect(closures(
            'class A { m() : number { return 1; } }',
            'class B extends A { m() : number { return [1].map((x : number) => super.m() + x)[0]; } }',
            'function f() : () => number { return () => arguments.length; }',
        )).toEqual(['2 closure-array-method [captures super]', '3 capturing-closure [captures arguments]']);
    });

    it('captures a `const` of a block', () => {
        expect(closures('function f(xs : number[]) : void {', '    if (xs.length > 0) {', '        const first = xs[0];', '        run(() => first);', '    }', '}')).toEqual(['4 capturing-closure [captures first]']);
    });

    it('captures a loop variable', () => {
        expect(closures('function f() : void {', '    for (let i = 0; i < 3; i++) run(() => i);', '}')).toEqual(['2 capturing-closure [captures i]']);
    });

    it('captures a `let` declared below it', () => {
        expect(closures('function f() : () => number {', '    const read = () => later;', '    let later = 2;', '    return read;', '}')).toEqual(['2 capturing-closure [captures later]']);
    });

    it('captures a function declared beside it inside a function (asc: a closure)', () => {
        expect(closures('function f() : number {', '    function a() : number { return 1; }', '    function b() : number { return a() + 1; }', '    return b();', '}')).toEqual(['3 capturing-closure [captures a]']);
    });

    it('does not capture an import, named or default, nor a module `const`, function, class or enum', () => {
        expect(scan([
            "import { a, b, twice } from './other';",
            'const LIMIT : number = 3;',
            'enum Zone { HOME }',
            'class Thing { n : number = 1; }',
            'function helper(x : number) : number { return x; }',
            'export function f(xs : number[]) : number[] {',
            '    return xs.map((x : number) => twice(x) + a + b + LIMIT + helper(Zone.HOME) + new Thing().n);',
            '}',
        ].join('\n'), CLOSURES, OTHER_FILE)).toEqual([]);
    });

    it('does not capture a name its own parameter shadows, but does capture one a parameter of an outer function shadows', () => {
        expect(closures(
            'const n : number = 1;',
            'function f() : void { const k = 2; run((k : number) => k + n); }',
            'function g(n : number) : () => number { return () => n; }',
        )).toEqual(['3 capturing-closure [captures n]']);
    });

    it('flags only the inner of two nested arrows when only it captures', () => {
        // The outer reads `xs` (the function's parameter) to call `xs.map`; the inner reads only `a`. Inner first: each is told as it is left.
        expect(closures('export const f = (xs : number[]) : number[][] => xs.map((a : number) => xs.map((b : number) => a + b));')).toEqual([
            '1 closure-array-method [captures a]',
            '1 closure-array-method [captures xs]',
        ]);
        expect(closures('export function f() : void {', '    run((a : number) => {', '        run((b : number) => a + b);', '    });', '}')).toEqual(['3 capturing-closure [captures a]']);
    });

    it('flags both of two nested arrows when the inner reaches past the outer', () => {
        expect(closures('function f(seed : number) : void {', '    run(() => {', '        run(() => seed);', '    });', '}')).toEqual([
            '2 capturing-closure [captures seed]',
            '3 capturing-closure [captures seed]',
        ]);
    });

    it('lets a callback that captures nothing go to `sort`, and flags one that does as a loop', () => {
        expect(closures(
            'function f(xs : number[], by : number) : void {',
            '    xs.sort((a : number, b : number) => a - b);',
            '    xs.sort((a : number, b : number) => a * by - b);',
            '}',
        )).toEqual(['3 closure-array-method [captures by]']);
    });

    it('tells the array methods from listeners, sources and factories', () => {
        expect(closures(
            'function f(xs : number[], n : number) : void {',
            '    xs.forEach((x : number) => use(x + n));',
            '    const keep = xs.filter((x : number) => x > n);',
            '    signal.on((x : number) => use(x + n));',
            '    const cmp = (a : number, b : number) => a - b * n;',
            '    xs.sort(cmp);',
            '}',
        )).toEqual(['2 closure-array-method [captures n]', '3 closure-array-method [captures n]', '4 capturing-closure [captures n]', '5 capturing-closure [captures n]']);
    });

    it('lets a function passed by name go: a module function, or a static method', () => {
        expect(closures(
            'function double(x : number) : number { return x * 2; }',
            'class Maths { static half(x : number) : number { return x / 2; } }',
            'export function f(xs : number[]) : number[] { return xs.map(double).map(Maths.half); }',
        )).toEqual([]);
    });

    it('lets an immediately-called arrow at the top of the module go, but not an arrow inside it that reads its locals', () => {
        expect(closures(
            'const TABLE : number[] = ((): number[] => { const out : number[] = []; for (let i = 0; i < 3; i++) out.push(i); return out; })();',
            'const READERS : (() => number)[] = ((): (() => number)[] => { const base = 2; return [() => base]; })();',
        )).toEqual(['2 capturing-closure [captures base]']);
    });

    it('flags a class-field arrow that uses `this`, and lets one that doesn\'t go', () => {
        expect(closures(
            'class Clock {',
            '    ticks : number = 0;',
            '    onTick : () => void = () => { this.ticks++; };',
            '    double : (x : number) => number = (x : number) => x * 2;',
            '    static make : () => number = () => 1;',
            '}',
        )).toEqual(['3 capturing-closure [captures this]']);
    });

    it('lets a method\'s arrow that reads only its own parameters and locals go', () => {
        expect(closures('class A {', '    m(xs : number[]) : number[] {', '        return xs.map((x : number) => { const y = x * 2; return y + 1; });', '    }', '}')).toEqual([]);
    });

    it('flags a nested function that captures, and lets one that doesn\'t go', () => {
        expect(closures(
            'function outer(base : number) : number {',
            '    function scaled(x : number) : number { return x * base; }',
            '    function plain(x : number) : number { return x * 2; }',
            '    return scaled(3) + plain(1);',
            '}',
        )).toEqual(['2 capturing-closure [captures base]']);
    });

    it('flags a function expression that captures', () => {
        expect(closures('function f(n : number) : () => number {', '    return function () : number { return n; };', '}')).toEqual(['2 capturing-closure [captures n]']);
    });

    it('flags a method or getter of an object literal that reads a local', () => {
        expect(closures(
            'function f(feature : Thing) : Source {',
            '    return {',
            '        get isDone() : boolean { return feature.done; },',
            '        press() : void { feature.go(); },',
            '        priority: 1,',
            '    };',
            '}',
        )).toEqual(['3 capturing-closure [captures feature]', '4 capturing-closure [captures feature]']);
    });

    it('does not count a `this` inside a function of its own, nor a closure at the top of the module', () => {
        expect(closures(
            'export const top = (x : number) : number => x + 1;',
            'export function f() : () => number {',
            '    return function (this : Thing) : number { return this.n; };',
            '}',
        )).toEqual([]);
    });

    it('does not count names in types', () => {
        expect(closures('function f<T>(make : () => T) : () => T[] {', '    return () : T[] => [];', '}')).toEqual([]);
    });

    it('does not count a destructured parameter\'s own names, or a default that reads an earlier parameter', () => {
        expect(closures('function f() : void {', '    run(({ x, y } : Point, scale : number = x) => x * y * scale);', '}')).toEqual([]);
    });

    it('counts a closure that writes to a local as capturing it', () => {
        expect(closures('function f(xs : number[]) : number {', '    let total = 0;', '    xs.forEach((x : number) => { total += x; });', '    return total;', '}')).toEqual(['3 closure-array-method [captures total]']);
    });
});

describe('the other rules, on fixtures', () => {
    const rules = (...ids : DialectRule[]) => (...lines : string[]) => scan(lines.join('\n'), ids);

    it('tells the library\'s types and globals from the game\'s own of the same name', () => {
        const banned = rules(DialectRule.BANNED_TYPE, DialectRule.BANNED_GLOBAL);
        expect(banned(
            'class Node { next : Node | null = null; }',
            'export function f(ctx : CanvasRenderingContext2D, map : ReadonlyMap<string, number>) : string { return JSON.stringify(map) + String(1); }',
            'export const fixed = new StaticArray<i32>(3);',
        )).toEqual(['2 banned-type', '2 banned-type', '2 banned-global [JSON]', '2 banned-global [String(]', '3 banned-type [StaticArray]']);
    });

    it('allows `Ref | null` and nothing else in a union, and no value type with null', () => {
        expect(rules(DialectRule.UNION_TYPE)(
            'enum Zone { HOME }',
            'class Thing { n : number = 1; }',
            'export let a : Thing | null = null;',
            'export let b : string | null = null;',
            'export let c : number | null = null;',
            'export let d : Zone | null = null;',
            'export let e : Thing | string = \'\';',
        )).toEqual(['5 union-type [a value type cannot be null]', '6 union-type [a value type cannot be null]', '7 union-type']);
    });

    it('judges an object literal by the type it is written for', () => {
        const literals = rules(
            DialectRule.OBJECT_LITERAL, DialectRule.INTERFACE_LITERAL, DialectRule.CTOR_CLASS_LITERAL, DialectRule.UNTYPED_LITERAL,
            DialectRule.OBJECT_LITERAL_METHOD, DialectRule.GETTER_IN_LITERAL,
        );
        expect(literals(
            'class Point { x : number = 0; y : number = 0; }',
            'class Aim { from : Point = new Point(); }',
            'class Made { constructor(readonly x : number) {} }',
            'interface Shape { x : number; }',
            'const p : Point = { x: 1, y: 2 };',
            'const aims : Aim[] = [{ from: { x: 1, y: 2 } }];',
            'const m : Made = { x: 1 };',
            'const s : Shape = { x: 1 };',
            'const shapes : Shape[] = [];',
            'shapes.push({ x: 2 });',
            'use({ x: 3 });',
            'const odd : Point = { x: 1, y: 2, get z() : number { return 1; }, twice() : number { return 2; } };',
            'const loose = { x: 1 };',
        )).toEqual([
            '7 ctor-class-literal', '8 interface-literal', '10 interface-literal', '11 object-literal', '12 getter-in-literal', '12 object-literal-method',
            '13 untyped-literal',
        ]);
    });

    it('sees the type an object literal is written for through calls, Maps, locals, fields and other files', () => {
        const literals = rules(DialectRule.OBJECT_LITERAL, DialectRule.INTERFACE_LITERAL, DialectRule.CTOR_CLASS_LITERAL);
        const files = new Map([['other.ts', [
            'export class Choice { label : string = \'\'; }',
            'export class Script { choices : Choice[] = []; }',
            'export interface Shape { x : number; }',
        ].join('\n')]]);
        expect(scan([
            "import { Script, Shape } from './other';",
            'class Point { x : number = 0; }',
            'class Fight { begin(from : Point) : void {} }',
            'function place(at : Point) : void {}',
            'function shape(at : Shape) : void {}',
            'class Holder {',
            '    fight : Fight = new Fight();',
            '    points : Map<string, Point> = new Map<string, Point>();',
            '    go(rows : Point[][]) : void {',
            '        const fight = this.fight;',
            '        fight.begin({ x: 1 });',
            '        this.points.set(\'a\', { x: 2 });',
            '        place({ x: 3 });',
            '        rows[0].push({ x: 4 });',
            '        shape({ x: 5 });',
            '        unknown({ x: 6 });',
            '    }',
            '}',
            'export const script : Script = { choices: [{ label: \'Hello\' }] };',
        ].join('\n'), [DialectRule.OBJECT_LITERAL, DialectRule.INTERFACE_LITERAL, DialectRule.CTOR_CLASS_LITERAL], files)).toEqual(['15 interface-literal', '16 object-literal']);
        expect(literals('const a : number = 1;')).toEqual([]);
    });

    it('sees a field\'s type through a type parameter\'s constraint and a base class, and a string\'s `slice`', () => {
        expect(rules(DialectRule.NUMBER_TO_STRING, DialectRule.STRING_CONCAT)(
            'class Base { key : string = \'\'; }',
            'class Data extends Base {}',
            'class Spawner<D extends Data> {',
            '    placed : i32 = 0;',
            '    place(chunk : D, name : string) : string { return `${chunk.key}:${this.placed++}` + chunk.key + \':\' + name.slice(1); }',
            '}',
        )).toEqual([]);
    });

    it('guesses a Map read with no `has`, but not one asserted present', () => {
        expect(rules(DialectRule.MAP_GET_UNGUARDED)(
            'export function f(m : Map<string, number>, k : string) : number {',
            '    return m.get(k)! + (m.get(k) as number) + m.get(k);',
            '}',
        )).toEqual(['2 map-get-unguarded']);
    });

    it('flags a `for` counter typed number only where it indexes', () => {
        expect(rules(DialectRule.NUMBER_INDEX)(
            'export function f(xs : number[], step : number) : number {',
            '    let sum : number = 0;',
            '    for (let d : number = 0; d < 10; d += step) sum += d;',
            '    for (let i : number = 0; i < xs.length; i++) sum += xs[i];',
            '    return sum;',
            '}',
        )).toEqual(['4 number-index [a counter typed number]']);
    });

    it('flags a literal first in a bitwise expression only where it may land in an f64', () => {
        expect(rules(DialectRule.BITWISE_LITERAL_FIRST)(
            'const SHIFT = 4;',
            'export const TILES = 1 << SHIFT;',
            'export function f(state : i32, flags : number[]) : number {',
            '    let bits = 0;',
            '    bits |= 1 << state;',
            '    const ok = flags[1 << state] + i32(1 | state) + Math.imul(state, state | 1);',
            '    return Math.imul(state, 1 | state) + (1 << state);',
            '}',
        )).toEqual(['7 bitwise-literal-first', '7 bitwise-literal-first']);
    });

    it('flags a generic arrow, not a generic function', () => {
        expect(rules(DialectRule.GENERIC_ARROW)(
            'export const first = <T>(xs : T[]) : T => xs[0];',
            'export function last<T>(xs : T[]) : T { return xs[xs.length - 1]; }',
        )).toEqual(['1 generic-arrow']);
    });

    it('skips the branch of an `ASC_TARGET` test that only JavaScript runs, and the asc spelling under `changetype`', () => {
        expect(scan([
            'export function keysOf<K, V>(map : Map<K, V>) : K[] {',
            '    if (ASC_TARGET == 0) return Array.from<K>(map.keys());',
            '    return changetype<K[]>(map.keys());',
            '}',
        ].join('\n'), [DialectRule.ARRAY_FIND, DialectRule.MAP_ITERATOR])).toEqual([]);
    });

    it('tells an array\'s `find` and a Map\'s `values()` from a class\'s own methods of the same name', () => {
        expect(rules(DialectRule.ARRAY_FIND, DialectRule.MAP_ITERATOR)(
            'class World { find(id : number) : number { return id; } values() : number[] { return []; } }',
            'export function f(world : World, xs : number[], m : Map<string, number>) : number {',
            '    return world.find(1) + world.values().length + xs.find((x : number) => x > 1)! + m.values().length;',
            '}',
        )).toEqual(['3 array-find [find]', '3 map-iterator [values]']);
    });

    it('flags a whole-number division only where the values may part', () => {
        expect(rules(DialectRule.INT_DIVISION)(
            'const TILE = 32;',
            'const ODD = 33;',
            'export function f(xs : number[], a : i32, b : i32) : number {',
            '    return TILE / 2 + ODD / 2 + xs.length / 2 + f64(xs.length) / 2 + i32(a / b) + a / b + a / 2.5;',
            '}',
        )).toEqual(['4 int-division', '4 int-division', '4 int-division']);
    });

    it('flags a method taken as a value, not one called', () => {
        expect(rules(DialectRule.METHOD_REFERENCE)(
            'class A {',
            '    start(signal : Signal) : void { signal.on(this.update); this.update(); }',
            '    update() : void {}',
            '}',
        )).toEqual(['2 method-reference [update]']);
    });

    it('wants return types on functions and methods, field types, and parameter types outside callbacks', () => {
        expect(rules(DialectRule.MISSING_RETURN_TYPE, DialectRule.UNTYPED_FIELD, DialectRule.UNTYPED_PARAM)(
            'class A {',
            '    count = 0;',
            '    typed : number = 0;',
            '    go(fast = false) { return fast; }',
            '    get size() { return 1; }',
            '}',
            'function g(x : number) { return [x].map((y) => y + 1); }',
            'const h = (x : number) => x;',
            'const k : (x : number) => number = (x) => x;',
        )).toEqual(['2 untyped-field', '4 missing-return-type', '4 untyped-param', '5 missing-return-type', '7 missing-return-type', '8 missing-return-type']);
    });

    it('guesses which numbers are printed as f64s', () => {
        expect(rules(DialectRule.NUMBER_TO_STRING)(
            'export function f(n : number, i : i32, name : string, xs : number[]) : string {',
            '    return `${n} ${i} ${name} ${xs.length} ${i32(n)}` + n.toString() + i.toString() + xs.join(\',\');',
            '}',
        )).toEqual(['2 number-to-string [n]', '2 number-to-string [n]', '2 number-to-string [xs.join]']);
    });

    it('guesses a nullable field used after a check on itself, not on a local copy or with `!`', () => {
        expect(rules(DialectRule.FIELD_NARROWING)(
            'class Node {',
            '    next : Node | null = null;',
            '    value : number = 0;',
            '    a() : number { if (this.next !== null) return this.next.value; return 0; }',
            '    b() : number { const next = this.next; if (next !== null) return next.value; return 0; }',
            '    c() : number { if (this.next === null) return 0; return this.next!.value; }',
            '    d() : number { if (this.next === null) return 0; return this.next.value; }',
            '}',
        )).toEqual(['4 field-narrowing [this.next]', '7 field-narrowing [this.next]']);
    });

    it('wants a type on a const or let set from whole numbers alone, not on a `for` counter or a fraction', () => {
        expect(rules(DialectRule.UNTYPED_WHOLE_NUMBER)(
            'const MAX_BONUS = 40;',
            'const MINUTE = 2 * 60, BITS = 1 << 14, LOW = -(3), MASK = 0xff;',
            'const HALF = 0.5, BIG = 1e3, TYPED : number = 40, NAMED = MAX_BONUS * 2;',
            'export function f(xs : number[]) : number {',
            '    let count = 0;',
            '    for (let i = 0; i < xs.length; i++) count++;',
            '    return count;',
            '}',
        )).toEqual([
            '1 untyped-whole-number [MAX_BONUS]',
            '2 untyped-whole-number [MINUTE]',
            '2 untyped-whole-number [BITS]',
            '2 untyped-whole-number [LOW]',
            '2 untyped-whole-number [MASK]',
            '5 untyped-whole-number [count]',
        ]);
    });

    it('guesses a `let` that won\'t stay whole, not a counter', () => {
        expect(rules(DialectRule.UNANNOTATED_INT_LET)(
            'export function f(xs : number[]) : number {',
            '    let count = 0;',
            '    let total = 0;',
            '    for (let i = 0; i < xs.length; i++) { count++; total += xs[i]; }',
            '    return total / count;',
            '}',
        )).toEqual(['3 unannotated-int-let [total]']);
    });

    it('guesses `this` read in a constructor before every field without an initialiser is set', () => {
        expect(rules(DialectRule.THIS_BEFORE_FIELDS_SET)(
            'class Body { held : boolean = false; }',
            'class World {',
            '    readonly body : Body = new Body();',
            '    readonly status : Status;',
            '    constructor() { this.status = new Status(this.body); }',
            '}',
            'class Fine {',
            '    readonly status : Status;',
            '    late! : Status;',
            '    constructor(body : Body) { this.status = new Status(body); this.status.go(); }',
            '}',
        )).toEqual(['5 this-before-fields-set']);
    });

    it('flags only the relative spelling\'s rivals among imports', () => {
        expect(rules(DialectRule.ALIAS_IMPORT, DialectRule.IMPORT_TYPE)(
            "import { a } from '@sim/engine/util/a';",
            "import type { B } from './b';",
            "import { type C, d } from '../c';",
            "import { e } from '@client/art/e';",
            "export type { B } from './b';",
        )).toEqual(['1 alias-import [@sim/engine/util/a]', '2 import-type', '3 import-type', '5 import-type']);
    });
});
