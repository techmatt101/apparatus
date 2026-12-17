import { describe, expect, it } from 'vitest';
import { Prioritised } from './Prioritised';

function item(name : string, priority : number) {
    return { name, priority };
}

function names(list : Prioritised<{ name : string; priority : number }>) {
    return list.items.map((each) => each.name);
}

describe('Prioritised', () => {
    it('starts empty', () => {
        expect(names(new Prioritised<{ name : string; priority : number }>())).toEqual([]);
    });

    it('comes out lowest priority number first, whatever order they went in', () => {
        const list = new Prioritised<{ name : string; priority : number }>();
        list.add(item('c', 2));
        list.add(item('a', 0));
        list.add(item('d', 3));
        list.add(item('b', 1));
        expect(names(list)).toEqual(['a', 'b', 'c', 'd']);
    });

    it('keeps equal priorities in the order they were added', () => {
        const list = new Prioritised<{ name : string; priority : number }>();
        list.add(item('first', 1));
        list.add(item('early', 0));
        list.add(item('second', 1));
        list.add(item('late', 2));
        list.add(item('third', 1));
        expect(names(list)).toEqual(['early', 'first', 'second', 'third', 'late']);
    });

    it('takes out only the one removed, and ignores one that was never added', () => {
        const list = new Prioritised<{ name : string; priority : number }>();
        const a = item('a', 0), b = item('b', 0), c = item('c', 1);
        list.add(a);
        list.add(b);
        list.add(c);
        list.remove(b);
        list.remove(item('stranger', 0));
        expect(names(list)).toEqual(['a', 'c']);
        list.remove(a);
        list.remove(c);
        expect(names(list)).toEqual([]);
    });

    it('can be walked more than once', () => {
        const list = new Prioritised<{ name : string; priority : number }>();
        list.add(item('a', 0));
        list.add(item('b', 1));
        expect(names(list)).toEqual(['a', 'b']);
        expect(names(list)).toEqual(['a', 'b']);
    });

    it('finishes a walk under way over things as they were, adding or removing showing from the next walk', () => {
        const list = new Prioritised<{ name : string; priority : number }>();
        const a = item('a', 0), b = item('b', 1);
        list.add(a);
        list.add(b);
        const seen : string[] = [];
        for (const each of list.items) {
            seen.push(each.name);
            if (each === a) {
                list.remove(b);
                list.add(item('early', -1));
                list.add(item('late', 5));
            }
        }
        expect(seen).toEqual(['a', 'b']);
        expect(names(list)).toEqual(['early', 'a', 'late']);
    });
});
