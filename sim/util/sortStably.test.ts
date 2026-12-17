import { describe, expect, it } from 'vitest';
import { StableSorter, sortStably } from './sortStably';
import { Random } from '../../contract/math/random';

class Item {
    constructor(readonly key : number, readonly place : number) {}
}

const byKey = (a : Item, b : Item) : i32 => a.key < b.key ? -1 : a.key > b.key ? 1 : 0;

function items(random : Random, count : number) : Item[] {
    const made : Item[] = [];
    for (let i = 0; i < count; i++) made.push(new Item(Math.floor(random.next() * 10), i));
    return made;
}

describe('sorting stably', () => {
    it('keeps equal items in the order they came, as JavaScript sorts', () => {
        const random = new Random(5);
        for (const count of [0, 1, 7, 16, 17, 48, 49, 300]) {
            const list = items(random, count);
            const expected = [...list].sort(byKey);
            expect(sortStably(list, byKey)).toEqual(expected);
        }
    });

    it('sorts the same with its merge list kept from sort to sort, the lists growing and shrinking', () => {
        const random = new Random(9);
        const sorter = new StableSorter<Item>();
        for (const count of [300, 20, 0, 500, 33, 300]) {
            const list = items(random, count);
            const expected = sortStably([...list], byKey);
            expect(sorter.sort(list, byKey)).toEqual(expected);
        }
    });

    it("gives a sort started from inside another one's comparison a list of its own", () => {
        const random = new Random(3);
        const sorter = new StableSorter<Item>();
        const inner = items(random, 40);
        const innerSorted : Item[][] = [];
        const outer = items(random, 60);
        const sorted = sorter.sort(outer, (a, b) => {
            if (innerSorted.length < 3) innerSorted.push(sorter.sort([...inner], byKey));
            return byKey(a, b);
        });
        expect(sorted).toEqual(sortStably([...outer], byKey));
        for (const list of innerSorted) expect(list).toEqual(sortStably([...inner], byKey));
    });
});
