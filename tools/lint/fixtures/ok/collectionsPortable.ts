// Map and Set iteration through lib/portable.ts's keysOf/valuesOf/setValuesOf (an ASC_TARGET branch).
import { keysOf, setValuesOf, valuesOf } from '../lib/portable';

export function mapKeysAndValuesInOrder() : string {
    const map = new Map<string, i32>();
    map.set('z', 1);
    map.set('a', 2);
    map.set('m', 3);
    map.delete('a');
    map.set('a', 4);
    const keys = keysOf(map);
    const values = valuesOf(map);
    let out = '';
    for (let i = 0; i < keys.length; i++) out += keys[i] + values[i].toString();
    return out;
}

export function setOfNumbers() : string {
    const set = new Set<i32>();
    set.add(3);
    set.add(1);
    set.add(3);
    set.delete(9);
    const values = setValuesOf(set);
    let out = set.size.toString() + ':';
    for (let i = 0; i < values.length; i++) out += values[i].toString();
    return out + (set.has(1) ? 'y' : 'n');
}
