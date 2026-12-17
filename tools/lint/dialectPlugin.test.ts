import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DIALECT_RULES, DialectRule } from './dialect.scan.ts';
import plugin from './dialectPlugin.ts';

const ENGINE = fileURLToPath(new URL('../../', import.meta.url));

/** What one of the plugin's rules reports for a file, as oxlint would hand it over: `line: message`. */
function lint(rule : DialectRule, path : string, ...lines : string[]) : string[] {
    const reported : string[] = [];
    const visitor = plugin.rules[rule].create({
        filename: `${ENGINE}${path}`,
        sourceCode: { text: lines.join('\n') },
        report: ({ message, loc }) => reported.push(`${loc.start.line}: ${message}`),
    });
    visitor.Program();
    return reported;
}

describe('the dialect plugin', () => {
    it('has a rule for each of the scanner\'s', () => {
        expect(Object.keys(plugin.rules)).toEqual(DIALECT_RULES.map((info) => info.rule));
    });

    it('reports each finding at its line, with what to write instead, in sim/ and contract/ (the engine\'s and its modules\') but not their tests', () => {
        const source = ['export class A {', '    #x : number = 1;', '}', 'export const b : number | undefined = 1;'];
        expect(lint(DialectRule.HASH_PRIVATE, 'sim/core/Planted.ts', ...source)).toEqual(['2: `#private` members and their uses. Write instead: `private` (TS1127 under asc)']);
        expect(lint(DialectRule.UNDEFINED, 'contract/Planted.ts', ...source)).toHaveLength(1);
        expect(lint(DialectRule.UNDEFINED, 'mapgen/sim/Planted.ts', ...source)).toHaveLength(1);
        expect(lint(DialectRule.HASH_PRIVATE, 'sim/core/Planted.test.ts', ...source)).toEqual([]);
        expect(lint(DialectRule.HASH_PRIVATE, 'runtime/Planted.ts', ...source)).toEqual([]);
    });
});
