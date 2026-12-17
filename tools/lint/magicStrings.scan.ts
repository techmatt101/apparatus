/**
 * Magic strings in a tree of TypeScript, read straight from the source text.
 *
 * A magic string is a string literal the program compares, switches on, looks
 * up by or passes to say which thing it means: a name the code gives to
 * something, written out by hand wherever it's used. Such a name belongs in an
 * enum (string-valued where it leaves the program), declared once beside what
 * owns it. Used by a game's lint rule (its own exceptions); like `architecture.scan.ts`, it uses
 * only erasable TypeScript, so Node can load it as it is.
 */
import { maskSource } from './architecture.scan.ts';

/**
 * What gives a string literal away as a name. (A union here, not an enum, so Node can load this file by
 * stripping its types: an enum isn't erasable. This file sits outside the folders the guard reads.)
 */
export type MagicKind =
    /** A type that is a union of two or more string literals: `'still' | 'carried'`. */
    | 'union'
    /** A type that is one string literal: `kind : 'card';`, `FavourDefinition<'overlay'>`, `| { kind : 'end' }`, `'x' | Other`. */
    | 'literal-type'
    /** Compared with `===`, `!==`, `==` or `!=`. */
    | 'compared'
    /** Switched on: `case 'x':`. */
    | 'case'
    /** The first argument of a function that names a thing by it: `track('…'`, `spawnCharacter('…'`, `new Entity('…'`. */
    | 'named'
    /** A feature's name for its part of a saved game: `saveAs = '…'`. */
    | 'save-as';

/** One magic string found in a file. */
export interface MagicString {
    readonly kind : MagicKind;
    /** The literal's value; for a union, its members joined by ` | `. */
    readonly value : string;
    /** 1-based. */
    readonly line : number;
    /** The source line it's on, trimmed. */
    readonly text : string;
    /**
     * What it's used with: for `named`, the function; for `compared`, the other side as written (strings
     * blanked); for a union or literal type, `Pick`/`Omit` when it's that type function's list of keys.
     */
    readonly against : string;
}

/** Functions whose first argument names a thing: analytics events and the kinds of entity. */
export const NAMING_FUNCTIONS : readonly string[] = [
    'track', 'trackEvent', 'spawnCharacter', 'spawnPart', 'spawnPickup', 'new Entity',
];

const COMPARISON = /(?:===|!==|==|!=)$/;

/** Every magic string in a file's source, in order. */
export function findMagicStrings(source : string) : MagicString[] {
    const { code, strings } = maskSource(source);
    const lines = source.split('\n');
    const lineStarts = [0];
    for (let k = 0; k < code.length; k++) if (code.charCodeAt(k) === 10) lineStarts.push(k + 1);
    const lineAt = (offset : number) => {
        let lo = 0;
        let hi = lineStarts.length - 1;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (lineStarts[mid] <= offset) lo = mid;
            else hi = mid - 1;
        }
        return lo + 1;
    };
    const found : MagicString[] = [];
    const add = (kind : MagicKind, at : number, value : string, against = '') => {
        const line = lineAt(at);
        found.push({ kind, value, line, text: lines[line - 1].trim(), against });
    };

    const literals = [...strings.keys()].sort((a, b) => a - b);
    const endOf = (at : number) => code.indexOf(code[at], at + 1) + 1;
    /** The code before a literal, back to the start of its line or statement, less trailing space. */
    const before = (at : number) => code.slice(Math.max(0, at - 160), at).replace(/\s+$/, '');
    const after = (at : number) => code.slice(endOf(at), endOf(at) + 160).replace(/^\s+/, '');
    const isBar = (text : string, atEnd : boolean) => atEnd ? /(?:^|[^|])\|$/.test(text) : /^\|(?!\|)/.test(text);

    const inUnion = new Set<number>();
    for (let k = 0; k < literals.length; k++) {
        const at = literals[k];
        if (inUnion.has(at)) continue;
        const b = before(at);
        const a = after(at);
        if (/\bfrom$|\bimport\s*\(?$|\bimport$/.test(b)) continue;

        // In a type: joined to others by `|`.
        if (isBar(b, true) || isBar(a, false)) {
            const members = [at];
            let last = at;
            for (let j = k + 1; j < literals.length; j++) {
                const between = code.slice(endOf(last), literals[j]);
                if (!/^\s*\|\s*$/.test(between)) break;
                members.push(literals[j]);
                last = literals[j];
            }
            for (const member of members) inUnion.add(member);
            const value = members.map((member) => strings.get(member)!).join(' | ');
            add(members.length > 1 ? 'union' : 'literal-type', at, value, keysOf(code, at));
            continue;
        }

        // Compared, either way round.
        if (COMPARISON.test(b)) {
            add('compared', at, strings.get(at)!, operandBefore(b.replace(COMPARISON, '').trimEnd()));
            continue;
        }
        if (/^(?:===|!==|==|!=)/.test(a)) {
            add('compared', at, strings.get(at)!, operandAfter(a.replace(/^(?:===|!==|==|!=)\s*/, '')));
            continue;
        }
        if (/\bcase$/.test(b) && a.startsWith(':')) {
            add('case', at, strings.get(at)!);
            continue;
        }

        // The first argument of a naming function.
        const call = /(?<![\w$])(new\s+Entity|[\w$]+)\s*(?:<[^<>()]*>)?\s*\($/.exec(b);
        if (call) {
            const name = call[1].replace(/\s+/, ' ');
            if (NAMING_FUNCTIONS.includes(name)) {
                add('named', at, strings.get(at)!, name);
                continue;
            }
        }
        if (/\bsaveAs\s*(?::[^=;]*)?=$/.test(b)) {
            add('save-as', at, strings.get(at)!, 'saveAs');
            continue;
        }

        // One literal as a type: a member `name : 'x';` (or `{ name : 'x' }` in a union of object types), a type
        // argument `<'x'>`, `as 'x'`, `type T = 'x';`.
        if ((/[\w$]\??\s*:$/.test(b) && a.startsWith(';') && !isTernaryElse(b))
            || (/[\w$]\??\s*:$/.test(b) && a.startsWith('}') && isInObjectType(code, at))
            || (b.endsWith('<') && a.startsWith('>'))
            || /\bas$/.test(b)
            || (/\btype\s+[\w$]+(?:<[^>]*>)?\s*=$/.test(b) && a.startsWith(';'))) {
            add('literal-type', at, strings.get(at)!, keysOf(code, at));
        }
    }
    return found;
}

/** Whether code ending in `:` is a ternary's `? … :` on its line (`cond ? a : 'b';` is a value, not a member's type). */
function isTernaryElse(codeBefore : string) : boolean {
    const line = codeBefore.slice(codeBefore.lastIndexOf('\n') + 1, -1);
    return /\?(?![.?:])[^:;{}]*$/.test(line);
}

/** Whether the braces round a position open an object type in a union or a type alias (`| {`, `type T = {`), not an object. */
function isInObjectType(code : string, at : number) : boolean {
    let depth = 0;
    for (let k = at - 1; k >= 0; k--) {
        const c = code[k];
        if (c === '}') depth++;
        else if (c === '{') {
            if (depth > 0) {
                depth--;
                continue;
            }
            return /(?:(?:^|[^|])\||&|\btype\s+[\w$]+(?:<[^>]*>)?\s*=)\s*$/.test(code.slice(Math.max(0, k - 80), k));
        }
    }
    return false;
}

/** For a type literal inside the second argument of `Pick<…, ` or `Omit<…, `, that type function's name: those are property names. */
function keysOf(code : string, at : number) : string {
    const back = code.slice(Math.max(0, at - 400), at);
    const m = /\b(Pick|Omit)\s*<[^<>]*,[\s|'"]*$/.exec(back);
    return m ? m[1] : '';
}

/** The operand at the end of some code: `typeof thing` or `this.state` from `if (typeof thing`. */
function operandBefore(code : string) : string {
    const m = /(?:typeof\s+)?[\w$.?![\]]*(?:\([^()]*\))?[\w$.?![\]]*$/.exec(code);
    return (m?.[0] ?? '').trim();
}

/** The operand at the start of some code. */
function operandAfter(code : string) : string {
    const m = /^(?:typeof\s+)?[\w$.?![\]]*(?:\([^()]*\))?[\w$.?![\]]*/.exec(code);
    return (m?.[0] ?? '').trim();
}
