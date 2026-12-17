import { describe, expect, it } from 'vitest';
import { SaveKind } from './SaveWriter';
import { SaveBuilder } from './SaveBuilder';

describe('SaveBuilder', () => {
    it('builds a saved value a value at a time, objects and arrays nested, keys in order', () => {
        const builder = new SaveBuilder();
        builder.object();
        builder.key('a');
        builder.array();
        builder.number(1.5);
        builder.string('x');
        builder.bool(true);
        builder.null();
        builder.end();
        builder.key('b');
        builder.number(2);
        builder.end();
        const built = builder.built;
        expect(built.kind).toBe(SaveKind.OBJECT);
        expect(built.keys).toEqual(['a', 'b']);
        const list = built.items[0];
        expect(list.items.map((item) => item.kind)).toEqual([SaveKind.NUMBER, SaveKind.STRING, SaveKind.BOOL, SaveKind.NULL]);
        expect([list.items[0].number, list.items[1].text, list.items[2].flag]).toEqual([1.5, 'x', true]);
        expect(built.items[1].number).toBe(2);
    });

    it('keeps the last value finished at the outermost level', () => {
        const builder = new SaveBuilder();
        expect(builder.built.kind).toBe(SaveKind.NULL);
        builder.string('first');
        builder.number(3);
        expect(builder.built.number).toBe(3);
    });
});
